// ============================================================
// POST /api/pay/[id]/confirm — 개인결제 토스 결제 승인 { paymentKey, orderId, amount }
// 금액·orderId는 DB 값과 대조 (토스 리다이렉트 쿼리는 위조 가능)
// ============================================================

import { after } from "next/server";
import { notifyCrewToShip } from "@/lib/live-order-ship";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { deductPoints, rewardPoints } from "@/lib/core-auth";
import { cancelPayment, confirmPayment } from "@/lib/tosspayments";
import { notifyAdminPayment } from "@/lib/kakao-friendtalk";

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
      return Response.json({ success: true, title: pp.title, amount: pp.amount, points: pp.point_amount });
    }
    if (pp.status !== "pending") {
      return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크입니다." }, { status: 400 });
    }
    const cardAmount = pp.amount - pp.point_amount;
    if (pp.toss_order_id !== orderId || cardAmount !== Number(amount)) {
      return Response.json({ success: false, error: "결제 금액 또는 주문 정보가 일치하지 않습니다." }, { status: 400 });
    }

    const result = await confirmPayment({ paymentKey, orderId, amount: cardAmount });

    if (pp.point_amount > 0) {
      try {
        await deductPoints({
          masterUserId: pp.master_user_id,
          amount: pp.point_amount,
          description: `개인결제 포인트 사용 (${pp.title})`,
        });
      } catch (err) {
        console.error("[pay/confirm] 포인트 차감 실패 → 카드 자동 취소:", id, err);
        try {
          await cancelPayment(result.paymentKey, { cancelReason: "포인트 차감 실패로 인한 자동 취소" });
        } catch (cancelErr) {
          console.error("[pay/confirm] 자동 취소 실패! 수동 취소 필요:", id, result.paymentKey, cancelErr);
          return Response.json({ success: false, error: "포인트 사용에 실패했습니다. 카드 취소는 판매자에게 문의해주세요." }, { status: 502 });
        }
        return Response.json({ success: false, error: "포인트를 사용하지 못해 카드 결제를 취소했습니다. 다시 시도해주세요." }, { status: 502 });
      }
    }

    const { data: saved, error: updErr } = await supabase
      .from("personal_payments")
      .update({
        status: "paid",
        payment_key: result.paymentKey,
        payment_method: result.method,
        paid_at: result.approvedAt,
        point_amount: pp.point_amount,
        master_user_id: pp.master_user_id,
      })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (updErr) {
      // 돈은 승인됨 — 관리자가 토스 상점관리자에서 대조할 수 있게 키를 남긴다
      console.error("[pay/confirm] 승인 후 상태 저장 실패! 수동 확인 필요:", id, result.paymentKey, updErr);
    } else if (!saved?.length) {
      // 결제하는 사이 관리자가 링크를 취소했거나 다른 창에서 먼저 결제됨 → 이번 결제는 되돌린다
      try {
        await cancelPayment(result.paymentKey, { cancelReason: "취소되었거나 이미 결제된 링크" });
        if (pp.point_amount > 0) {
          await rewardPoints({
            masterUserId: pp.master_user_id,
            amount: pp.point_amount,
            description: `개인결제 취소 포인트 반환 (${pp.title})`,
          });
        }
      } catch (err) {
        console.error("[pay/confirm] 되돌리기 실패! 카드·포인트 수동 확인 필요:", id, result.paymentKey, err);
        return Response.json({ success: false, error: "이미 닫힌 링크입니다. 환불은 판매자에게 문의해주세요." }, { status: 502 });
      }
      return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크라 이번 결제는 취소했습니다." }, { status: 409 });
    }

    // 라이브 주문서 카드 링크였으면 방송 크루에게 배송 알림
    if (!updErr) after(async () => {
      const { data: linked } = await supabase.from("live_form_orders").select("id").eq("payment_id", id).is("canceled_at", null);
      if (linked?.length) await notifyCrewToShip(supabase, linked.map((o) => o.id));
    });

    await notifyAdminPayment(
      `[아임모델 라이브] 개인결제 완료\n- 항목: ${pp.title}\n- 결제자: ${pp.customer_name ?? "-"}\n- 금액: ${Number(pp.amount).toLocaleString()}원`
    );

    return Response.json({ success: true, title: pp.title, amount: pp.amount, points: pp.point_amount });
  } catch (err) {
    console.error("[POST /api/pay/[id]/confirm]", err);
    return Response.json(
      { success: false, error: err instanceof Error ? err.message : "결제 승인 실패" },
      { status: 500 }
    );
  }
}
