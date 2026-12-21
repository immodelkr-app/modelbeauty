// ============================================================
// GET /api/live/[id]/auction — 시청자용 현재 경매 상태 (아임모델 라이브 전용 경매)
// 마감 시각이 지났으면 여기서 마감을 확정한다 (DB 함수가 멱등이라 여러 화면이 동시에 불러도 한 번만 닫힘).
// 남은 시간은 ms로 내려 보내 폰 시계와 상관없이 카운트다운한다.
// ============================================================

import { maskNickname, type LiveAuction } from "@/lib/live-auction";
import { notifyNewWinners } from "@/lib/live-auction-server";
import { trustedMasterUserId } from "@/lib/session-user";
import { createSupabaseAdmin, createSupabaseServerClient } from "@/lib/supabase/server";

async function currentAuction(admin: ReturnType<typeof createSupabaseAdmin>, streamId: string) {
  const { data, error } = await admin
    .from("live_auctions")
    .select("*")
    .eq("stream_id", streamId)
    .in("status", ["open", "closed"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();

    let a = await currentAuction(admin, id);
    if (!a) return Response.json({ success: true, data: null });

    if (a.status === "open" && Date.now() >= Date.parse(a.ends_at)) {
      const { data: closed, error } = await admin.rpc("live_auction_close", { p_auction_id: a.id });
      if (error) throw error;
      if (closed) await notifyNewWinners(admin, a.id, id);
      a = await currentAuction(admin, id);
      if (!a) return Response.json({ success: true, data: null });
    }

    const { data: { user } } = await (await createSupabaseServerClient()).auth.getUser();
    let myBest: number | null = null;
    let myPayment: LiveAuction["myPayment"] = null;
    if (user) {
      const me = await trustedMasterUserId(user);
      const [bidResult, payResult] = await Promise.all([
        admin
          .from("live_auction_bids")
          .select("amount")
          .eq("auction_id", a.id)
          .eq("master_user_id", me)
          .order("amount", { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from("personal_payments")
          .select("id, amount, status, pay_due_at")
          .eq("live_auction_id", a.id)
          .eq("bidder_id", me)
          .maybeSingle(),
      ]);
      if (bidResult.error) throw bidResult.error;
      if (payResult.error) throw payResult.error;
      myBest = bidResult.data?.amount ?? null;
      const p = payResult.data;
      if (p) {
        myPayment = {
          id: p.id,
          amount: p.amount,
          status: p.status,
          dueMsLeft: Math.max(0, Date.parse(p.pay_due_at) - Date.now()),
        };
      }
    }

    const { data: topRows, error: topError } = await admin
      .from("live_auction_bids")
      .select("nickname")
      .eq("auction_id", a.id)
      .eq("amount", a.current_price ?? -1)
      .order("created_at");
    if (topError) throw topError;

    const inTop = a.current_price !== null && myBest === a.current_price;
    const data: LiveAuction = {
      id: a.id,
      status: a.status,
      title: a.title,
      startPrice: a.start_price,
      bidStep: a.bid_step,
      maxPrice: a.max_price,
      winnerCount: a.winner_count,
      unpaidPolicy: a.unpaid_policy,
      currentPrice: a.current_price,
      topCount: a.top_count,
      topBidders: topRows.map((r) => maskNickname(r.nickname)),
      joinPrice: a.current_price !== null && a.top_count < a.winner_count && !inTop ? a.current_price : null,
      raisePrice: a.current_price === null ? a.start_price : a.current_price + a.bid_step,
      bidCount: a.bid_count,
      msLeft: a.status === "open" ? Math.max(0, Date.parse(a.ends_at) - Date.now()) : 0,
      extensionsLeft: a.max_extensions - a.extensions_used,
      inTop,
      myBest,
      myPayment,
    };
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/live/[id]/auction]", err);
    return Response.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
