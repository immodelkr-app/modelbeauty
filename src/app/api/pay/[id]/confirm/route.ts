// ============================================================
// POST /api/pay/[id]/confirm — 개인결제 토스 결제 승인 { paymentKey, orderId, amount }
// 금액·orderId는 DB 값과 대조 (토스 리다이렉트 쿼리는 위조 가능)
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { confirmPayment } from "@/lib/tosspayments";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = createSupabaseAdmin();
  try {
    const { id } = await params;
    const { paymentKey, orderId, amount } = (await request.json()) as {
      paymentKey?: string;
      orderId?: string;
      amount?: number;
    };
    if (!UUID_RE.test(id) || !paymentKey || !orderId || !amount) {
      return Response.json({ success: false, error: "결제 정보가 올바르지 않습니다." }, { status: 400 });
    }

    const { data: pp } = await supabase.from("personal_payments").select("*").eq("id", id).single();
    if (!pp) {
      return Response.json({ success: false, error: "결제 링크를 찾을 수 없습니다." }, { status: 404 });
    }

    // 성공 화면 새로고침 등으로 다시 호출된 경우
    if (pp.status === "paid" && pp.payment_key === paymentKey) {
      return Response.json({ success: true, title: pp.title, amount: pp.amount, method: pp.payment_method });
    }
    if (pp.status !== "pending") {
      return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크입니다." }, { status: 400 });
    }
    if (pp.toss_order_id !== orderId || pp.amount !== Number(amount)) {
      return Response.json({ success: false, error: "결제 금액 또는 주문 정보가 일치하지 않습니다." }, { status: 400 });
    }

    const result = await confirmPayment({ paymentKey, orderId, amount: pp.amount });

    const { error: updErr } = await supabase
      .from("personal_payments")
      .update({
        status: "paid",
        payment_key: result.paymentKey,
        payment_method: result.method,
        paid_at: result.approvedAt,
      })
      .eq("id", id)
      .eq("status", "pending");
    if (updErr) {
      // 돈은 승인됨 — 관리자가 토스 상점관리자에서 대조할 수 있게 키를 남긴다
      console.error("[pay/confirm] 승인 후 상태 저장 실패! 수동 확인 필요:", id, result.paymentKey, updErr);
    }

    return Response.json({ success: true, title: pp.title, amount: pp.amount, method: result.method });
  } catch (err) {
    console.error("[POST /api/pay/[id]/confirm]", err);
    return Response.json(
      { success: false, error: err instanceof Error ? err.message : "결제 승인 실패" },
      { status: 500 }
    );
  }
}
