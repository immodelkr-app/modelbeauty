// ============================================================
// GET /api/cron/pending-orders — Vercel Cron 전용 (CRON_SECRET 인증), 매일 1회
// 결제대기(status·payment_status 모두 pending) 주문 정리:
//   - 3일 경과: 주문자 앱에 결제 안내 푸시 1회 (payment_reminded_at 기록)
//   - 7일 경과: 삭제 (order_items 등은 FK cascade)
// 포인트·쿠폰은 결제 승인 시점에만 차감되므로 결제대기 주문을 지워도 돌려줄 것이 없다.
// 단, 토스에 결제 기록이 남아 있으면(승인 후 주문 갱신 실패 등) 지우지 않고 로그만 남긴다.
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";
import { findPaymentByOrderId } from "@/lib/tosspayments";

const REMIND_DAYS = 3;
const DELETE_DAYS = 7;
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const admin = createSupabaseAdmin();

    // ── 1. 7일 경과 → 삭제 ──
    const { data: stale, error: sErr } = await admin
      .from("orders")
      .select("id, order_number")
      .eq("status", "pending")
      .eq("payment_status", "pending")
      .is("payment_key", null)
      .lte("created_at", daysAgo(DELETE_DAYS))
      .limit(200);
    if (sErr) throw sErr;

    let deleted = 0;
    const kept: string[] = [];
    for (const o of stale ?? []) {
      try {
        const payment = await findPaymentByOrderId(o.id);
        if (payment && !["READY", "ABORTED", "EXPIRED", "CANCELED"].includes(payment.status)) {
          console.warn(`[pending-orders] ${o.order_number} 토스 결제 상태 ${payment.status} — 삭제하지 않음, 확인 필요`);
          kept.push(o.order_number);
          continue;
        }
      } catch (err) {
        console.error(`[pending-orders] ${o.order_number} 토스 조회 실패 — 이번엔 건너뜀:`, err);
        kept.push(o.order_number);
        continue;
      }
      // 조건부 삭제: 그 사이 결제가 완료된 주문은 지워지지 않는다
      const { data: del, error: dErr } = await admin
        .from("orders")
        .delete()
        .eq("id", o.id)
        .eq("status", "pending")
        .eq("payment_status", "pending")
        .select("id");
      if (dErr) {
        console.error(`[pending-orders] ${o.order_number} 삭제 실패:`, dErr);
        kept.push(o.order_number);
      } else if (del?.length) deleted++;
    }

    // ── 2. 3일 경과(아직 7일 전) → 앱푸시 1회 ──
    const { data: remind, error: rErr } = await admin
      .from("orders")
      .select("id, master_user_id")
      .eq("status", "pending")
      .eq("payment_status", "pending")
      .is("payment_reminded_at", null)
      .lte("created_at", daysAgo(REMIND_DAYS))
      .gt("created_at", daysAgo(DELETE_DAYS))
      .limit(500);
    if (rErr) throw rErr;

    // 한 사람이 여러 건이어도 푸시는 1번
    const byUser = new Map<string, string[]>();
    for (const o of remind ?? []) if (o.master_user_id) byUser.set(o.master_user_id, [...(byUser.get(o.master_user_id) ?? []), o.id]);

    let pushed = 0;
    if (byUser.size) {
      const { data: tokenRows, error: tErr } = await admin
        .from("push_tokens")
        .select("master_user_id, fcm_token")
        .eq("is_active", true)
        .in("master_user_id", [...byUser.keys()]);
      if (tErr) throw tErr;

      const dead: string[] = [];
      for (const [userId, orderIds] of byUser) {
        const tokens = (tokenRows ?? []).filter((t) => t.master_user_id === userId).map((t) => t.fcm_token);
        if (tokens.length) {
          try {
            const results = await sendPushToTokens(tokens, {
              title: "결제를 기다리는 주문이 있어요",
              body: `결제가 완료되지 않은 주문 ${orderIds.length}건이 있어요. 주문일로부터 ${DELETE_DAYS}일이 지나면 자동으로 삭제됩니다.`,
              linkUrl: "https://www.modelbeauty.kr/mypage/orders", // 앱은 신뢰 호스트 전체 URL만 연다
            });
            if (results.some((r) => r.success)) pushed++;
            dead.push(...results.filter((r) => r.shouldRemove).map((r) => r.token));
          } catch (err) {
            console.error("[pending-orders] 푸시 실패:", err);
            continue; // 다음 실행에서 다시 시도
          }
        }
        // 앱 미설치(토큰 없음)도 기록 — 매일 다시 시도하지 않게
        await admin.from("orders").update({ payment_reminded_at: new Date().toISOString() }).in("id", orderIds);
      }
      if (dead.length) await admin.from("push_tokens").update({ is_active: false }).in("fcm_token", dead);
    }

    return Response.json({ success: true, data: { deleted, kept, remindedUsers: byUser.size, pushed } });
  } catch (err: any) {
    console.error("[GET /api/cron/pending-orders] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
