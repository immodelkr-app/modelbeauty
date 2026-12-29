// ============================================================
// POST /api/live-order — 라이브 주문서 제출 (비회원)
// 금액은 받지 않는다. 방송 후 관리자가 /admin/live-orders 에서 입력
// ============================================================

import { after } from "next/server";
import { notifyAdminPayment } from "@/lib/crew-notify";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { openActivities, parseOrder } from "@/lib/live-form-orders";
import { isFullAddress } from "@/lib/live-order-sheet";

const ALERT_MAX = 30; // 누구나 쓸 수 있는 주문서라, 대량 등록 때 문자 요금이 쌓이지 않게 방송별 10분당 문자 수를 막는다

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (body?.website) return Response.json({ success: true }); // 사람 눈에 안 보이는 칸 → 자동 프로그램

    const { data, error: invalid } = parseOrder(body);
    if (!data) return fail(invalid);
    if (!isFullAddress(data.address)) return fail("주소 검색으로 도로명 주소를 선택하고 동·호수를 적어주세요.");
    if (body.consent !== true) return fail("개인정보 수집·이용에 동의해주세요.");

    const admin = createSupabaseAdmin();
    const activity = (await openActivities(admin)).find((a) => a.id === body.activityId);
    if (!activity) return fail("이 방송의 주문이 마감되었습니다. 주문은 방송 종료 2시간 뒤까지 받습니다.");

    // 자동 프로그램 대량 등록 방지 (10분 기준). 고객의 추가 주문은 막지 않는다
    const since = new Date(Date.now() - 600_000).toISOString();
    const recent = () => admin.from("live_form_orders").select("id", { count: "exact", head: true }).gte("created_at", since);
    const [mine, total] = await Promise.all([recent().eq("phone", data.phone), recent().eq("activity_id", activity.id)]);
    if (mine.error ?? total.error) throw mine.error ?? total.error;
    if ((mine.count ?? 0) >= 20 || (total.count ?? 0) >= 500) return fail("주문이 한꺼번에 몰렸습니다. 잠시 후 다시 시도해주세요.", 429);

    const { error } = await admin.from("live_form_orders").insert({ ...data, activity_id: activity.id, consented_at: new Date().toISOString() });
    if (error) throw error;

    // 운영자 주문 알림 문자 (실패해도 주문은 유지)
    const before = total.count ?? 0;
    if (before < ALERT_MAX) {
      after(() => notifyAdminPayment(
        `[아임모델 라이브] 새 라이브 주문\n- 방송: ${activity.crew_label}\n- 상품: ${data.product_name}${data.option_text ? ` / ${data.option_text}` : ""}\n- 수량: ${data.quantity}개\n- 주문자: ${data.customer_name} (${data.wants_card ? "카드" : "입금"})${before === ALERT_MAX - 1 ? "\n※ 주문이 몰려 문자를 잠시 멈춥니다. 라이브 주문서에서 확인해주세요." : ""}`
      ));
    }
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/live-order]", err);
    return fail("주문을 저장하지 못했습니다. 다시 시도해주세요.", 500);
  }
}
