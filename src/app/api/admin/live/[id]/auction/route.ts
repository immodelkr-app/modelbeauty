// ============================================================
// GET   /api/admin/live/[id]/auction — 최근 경매 + 입찰 기록 + 낙찰자 결제 상태 (Staff Only)
// POST  /api/admin/live/[id]/auction — 경매 등록
// PATCH /api/admin/live/[id]/auction — { auctionId, action: "cancel" | "archive" }
//                                       { paymentId, action: "pass" } 결제 기한이 지난 낙찰: 경매 설정대로 유찰 또는 차순위
// 낙찰자 결제 링크는 개인결제(personal_payments)라 문자 발송·환불은 관리자 개인결제 화면에서 한다.
// ============================================================

import { requireStaff } from "@/lib/auth-admin";
import { notifyNewWinners } from "@/lib/live-auction-server";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type Params = { params: Promise<{ id: string }> };
const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });
const isInt = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

async function latest(admin: ReturnType<typeof createSupabaseAdmin>, streamId: string) {
  const { data, error } = await admin
    .from("live_auctions")
    .select("*")
    .eq("stream_id", streamId)
    .neq("status", "archived")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function GET(_request: Request, { params }: Params) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    let auction = await latest(admin, id);
    if (!auction) return Response.json({ success: true, data: null });

    if (auction.status === "open" && Date.now() >= Date.parse(auction.ends_at)) {
      const { data: closed, error } = await admin.rpc("live_auction_close", { p_auction_id: auction.id });
      if (error) throw error;
      if (closed) await notifyNewWinners(admin, auction.id, id);
      auction = await latest(admin, id);
      if (!auction) return Response.json({ success: true, data: null });
    }

    const [bids, payments] = await Promise.all([
      admin
        .from("live_auction_bids")
        .select("nickname, amount, created_at")
        .eq("auction_id", auction.id)
        .order("amount", { ascending: false })
        .order("created_at")
        .limit(50),
      admin
        .from("personal_payments")
        .select("id, winner_nickname, winner_phone, amount, status, pay_due_at, point_amount, payment_method, paid_at, refunded_at, link_sent_at")
        .eq("live_auction_id", auction.id)
        .order("created_at"),
    ]);
    if (bids.error) throw bids.error;
    if (payments.error) throw payments.error;

    return Response.json({
      success: true,
      data: {
        auction: { ...auction, ms_left: Math.max(0, Date.parse(auction.ends_at) - Date.now()) },
        bids: bids.data,
        payments: payments.data,
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/live/[id]/auction]", err);
    return fail("서버 오류", 500);
  }
}

export async function POST(request: Request, { params }: Params) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const b = await request.json();
    const title = typeof b.title === "string" ? b.title.trim() : "";
    if (!title || title.length > 60) return fail("상품명을 60자 이내로 입력해주세요.");
    if (!isInt(b.startPrice, 100, 100_000_000)) return fail("시작가는 100원 이상이어야 합니다.");
    if (!isInt(b.bidStep, 1, 10_000_000)) return fail("입찰단위를 확인해주세요.");
    if (b.maxPrice !== null && !isInt(b.maxPrice, b.startPrice, 100_000_000)) return fail("상한가는 시작가 이상이어야 합니다.");
    if (!isInt(b.winnerCount, 1, 5)) return fail("낙찰 인원은 1~5명입니다.");
    if (!isInt(b.pointRatio, 0, 100)) return fail("포인트 사용 한도는 0~100%입니다.");
    if (!isInt(b.durationSec, 10, 3600)) return fail("진행시간은 10초~60분입니다.");
    if (!isInt(b.maxExtensions, 0, 10)) return fail("최대 연장횟수를 확인해주세요.");
    if (b.unpaidPolicy !== "void" && b.unpaidPolicy !== "next") return fail("미결제 시 처리 방식을 골라주세요.");

    const { error } = await createSupabaseAdmin().from("live_auctions").insert({
      stream_id: id,
      title,
      start_price: b.startPrice,
      bid_step: b.bidStep,
      max_price: b.maxPrice,
      winner_count: b.winnerCount,
      point_ratio: b.pointRatio,
      max_extensions: b.maxExtensions,
      unpaid_policy: b.unpaidPolicy,
      ends_at: new Date(Date.now() + b.durationSec * 1000).toISOString(),
    });
    if (error?.code === "23505") return fail("이미 진행 중인 경매가 있습니다.", 409);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/admin/live/[id]/auction]", err);
    return fail("서버 오류", 500);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { auctionId, paymentId, action } = await request.json();
    const admin = createSupabaseAdmin();

    if (action === "pass") {
      const { data: pp, error: ppError } = await admin
        .from("personal_payments")
        .select("live_auction_id, live_auctions!inner(stream_id)")
        .eq("id", paymentId)
        .eq("live_auctions.stream_id", id)
        .maybeSingle();
      if (ppError) throw ppError;
      if (!pp) return fail("낙찰 정보를 찾을 수 없습니다.", 404);

      const { data: result, error } = await admin.rpc("live_auction_pass", { p_payment_id: paymentId });
      if (error) throw error;
      if (result === "not_due") return fail("결제 기한(30분)이 지난 뒤에 처리할 수 있습니다.", 409);
      if (result === "not_pending") return fail("결제 대기 중인 낙찰만 처리할 수 있습니다.", 409);
      if (result === "passed") await notifyNewWinners(admin, pp.live_auction_id, id);
      return Response.json({ success: true, result });
    }

    if (action === "cancel" || action === "archive") {
      const { data, error } = await admin
        .from("live_auctions")
        .update(action === "cancel" ? { status: "cancelled", closed_at: new Date().toISOString() } : { status: "archived" })
        .eq("id", auctionId)
        .eq("stream_id", id)
        .in("status", action === "cancel" ? ["open"] : ["closed", "cancelled"])
        .select("id");
      if (error) throw error;
      if (!data.length) return fail(action === "cancel" ? "진행 중인 경매만 취소할 수 있습니다." : "끝난 경매만 내릴 수 있습니다.", 409);
      return Response.json({ success: true });
    }

    return fail("잘못된 요청입니다.");
  } catch (err) {
    console.error("[PATCH /api/admin/live/[id]/auction]", err);
    return fail("서버 오류", 500);
  }
}
