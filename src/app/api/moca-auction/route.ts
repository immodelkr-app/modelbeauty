// POST /api/moca-auction  body: { ticket } — 모카TV 경매 낙찰자의 결제 링크 생성·조회 / 취소
// 모카 서버(api/_auction.js)가 관리자를 확인하고 서명한 요청만 받는다. 같은 낙찰자로 여러 번 불러도 링크는 하나다.

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { verifyMocaTicket } from "@/lib/moca-ticket";

type Payload = { kind: string; auctionId: string; uid: string; title: string; amount: number; nickname: string; phone: string };

export async function POST(request: Request) {
  const p = verifyMocaTicket<Payload>((await request.json().catch(() => ({})))?.ticket);
  if (!p || !["auction-link", "auction-cancel"].includes(p.kind) || !p.auctionId || !p.uid) {
    return Response.json({ success: false, error: "잘못된 요청입니다." }, { status: 401 });
  }

  try {
    const supabase = createSupabaseAdmin();
    if (p.kind === "auction-cancel") {
      const { error } = await supabase
        .from("personal_payments")
        .update({ status: "canceled" })
        .eq("moca_auction_id", p.auctionId)
        .eq("moca_user_id", p.uid)
        .eq("status", "pending");
      if (error) throw error;
    } else {
      const { error } = await supabase.from("personal_payments").upsert(
        {
          moca_auction_id: p.auctionId,
          moca_user_id: p.uid,
          title: `경매 낙찰: ${p.title}`.slice(0, 100),
          amount: p.amount,
          winner_nickname: p.nickname,
          winner_phone: p.phone.replace(/\D/g, "") || null,
        },
        { onConflict: "moca_auction_id,moca_user_id", ignoreDuplicates: true }
      );
      if (error) throw error;
    }

    const { data, error } = await supabase
      .from("personal_payments")
      .select("status, amount, point_amount, link_sent_at, refunded_at")
      .eq("moca_auction_id", p.auctionId)
      .eq("moca_user_id", p.uid)
      .maybeSingle();
    if (error) throw error;
    return Response.json({ success: true, link: data });
  } catch (err) {
    console.error("[POST /api/moca-auction]", err);
    return Response.json({ success: false, error: "결제 링크를 처리하지 못했습니다." }, { status: 500 });
  }
}
