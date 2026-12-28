// ============================================================
// PATCH /api/admin/personal-payments/[id] — 결제 전 링크 취소 (관리자 전용)
// POST  /api/admin/personal-payments/[id] — { action: "send", pointRatio } 경매 낙찰자에게 결제 링크 문자
//                                           { action: "refund" } 카드 취소 + 사용한 포인트 반환
// ============================================================

import { requireStaff } from "@/lib/auth-admin";
import { rewardPoints } from "@/lib/core-auth";
import { sendSms } from "@/lib/crew-notify";
import { smsFailText } from "@/lib/sms-error";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { cancelPayment } from "@/lib/tosspayments";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

export async function PATCH(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .update({ status: "canceled" })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (error) throw error;
    if (!data?.length) return fail("결제대기 상태인 링크만 취소할 수 있습니다.");
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/admin/personal-payments/[id]]", err);
    return fail("서버 오류가 발생했습니다.", 500);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { action, pointRatio } = (await request.json()) as { action?: string; pointRatio?: number };
    const supabase = createSupabaseAdmin();

    if (action === "send") {
      if (!Number.isInteger(pointRatio) || pointRatio! < 0 || pointRatio! > 100) return fail("포인트 사용 한도가 올바르지 않습니다.");
      const { data: pp, error } = await supabase
        .from("personal_payments")
        .update({ point_ratio: pointRatio })
        .eq("id", id)
        .eq("status", "pending")
        .not("winner_phone", "is", null)
        .select("title, amount, winner_phone")
        .maybeSingle();
      if (error) throw error;
      if (!pp) return fail("연락처가 있는 결제대기 링크만 문자로 보낼 수 있습니다.");

      let failText = smsFailText(null);
      const sent = await sendSms(
        [pp.winner_phone],
        `[아임모델 라이브] ${pp.title}\n결제 금액: ${pp.amount.toLocaleString()}원\n아래 링크에서 결제해주세요.${pointRatio ? " 로그인하면 포인트도 쓸 수 있어요." : ""}\nhttps://www.modelbeauty.kr/pay/${id}`
      ).catch((e) => {
        console.error("[POST /api/admin/personal-payments/[id]] 문자 실패", e);
        failText = smsFailText(e);
        return 0;
      });
      if (!sent) return fail(failText, 502);
      await supabase.from("personal_payments").update({ link_sent_at: new Date().toISOString() }).eq("id", id);
      return Response.json({ success: true });
    }

    if (action === "refund") {
      // 먼저 상태를 바꿔 선점해야 두 번 눌러도 포인트가 한 번만 돌아간다
      const { data: pp, error } = await supabase
        .from("personal_payments")
        .update({ status: "canceled", refunded_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "paid")
        .select("title, payment_key, point_amount, master_user_id")
        .maybeSingle();
      if (error) throw error;
      if (!pp) return fail("결제완료 상태인 건만 환불할 수 있습니다.");

      if (pp.payment_key) {
        try {
          await cancelPayment(pp.payment_key, { cancelReason: "판매자 환불" });
        } catch (err) {
          console.error("[personal-payments refund] 카드 취소 실패:", id, err);
          await supabase.from("personal_payments").update({ status: "paid", refunded_at: null }).eq("id", id);
          return fail(`카드 취소에 실패했습니다: ${err instanceof Error ? err.message : "알 수 없는 오류"}`, 502);
        }
      }
      if (pp.point_amount > 0) {
        try {
          await rewardPoints({ masterUserId: pp.master_user_id, amount: pp.point_amount, description: `개인결제 환불 포인트 반환 (${pp.title})` });
        } catch (err) {
          console.error("[personal-payments refund] 포인트 반환 실패! 수동 지급 필요:", id, err);
          return fail(`카드는 취소됐지만 포인트를 돌려주지 못했습니다. 회원 관리에서 ${pp.point_amount.toLocaleString()}P를 지급해주세요.`, 502);
        }
      }
      return Response.json({ success: true });
    }

    return fail("잘못된 요청입니다.");
  } catch (err) {
    console.error("[POST /api/admin/personal-payments/[id]]", err);
    return fail("서버 오류가 발생했습니다.", 500);
  }
}
