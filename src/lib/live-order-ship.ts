// 라이브 주문서 발송 처리 — 관리자(/admin/live-orders)와 크루(/crew/shipping)가 함께 쓴다

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { notifyCrews, sendSms } from "@/lib/crew-notify";
import { loadFormOrders, type FormOrder } from "@/lib/live-form-orders";
import { isPaid, needsShipAlert } from "@/lib/live-order-sheet";
import { CARRIER_CODES } from "@/lib/sweettracker";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

/** 입금완료된 주문이 생기면 방송 크루에게 앱 푸시. 실패해도 입금 처리는 유지되도록 예외를 던지지 않는다 */
export async function notifyCrewToShip(admin: ReturnType<typeof createSupabaseAdmin>, orderIds: string[]) {
  try {
    const { data, error } = await admin.from("live_form_orders").select("id, activity_id, activity:crew_external_activities(crew_ids)").in("id", orderIds);
    if (error) throw error;
    const rows = data as unknown as { id: string; activity_id: string; activity: { crew_ids: string[] } }[];
    for (const [activityId, crewIds] of new Map(rows.map((r) => [r.activity_id, r.activity.crew_ids]))) {
      const orders = await loadFormOrders(admin, [activityId]);
      if (!needsShipAlert(orders, orderIds)) continue;
      const count = orders.filter((o) => isPaid(o) && !o.canceled_at && !o.shipped_at).length;
      if (!count) continue;
      await notifyCrews(admin, crewIds ?? [], "push", {
        title: "📦 보낼 주문이 생겼습니다",
        body: `입금이 확인된 주문 ${count}건이 있어요. 주소를 확인하고 송장번호를 넣어주세요.`,
        linkUrl: "https://www.modelbeauty.kr/crew/shipping",
      });
    }
  } catch (e) {
    console.error("[notifyCrewToShip]", orderIds, e);
  }
}

/** 한 고객의 주문들을 송장 하나로 발송 처리하고 고객에게 문자. edit = 이미 보낸 송장번호 수정 */
export async function shipOrders(admin: ReturnType<typeof createSupabaseAdmin>, orders: FormOrder[], body: { carrierCode?: unknown; trackingNo?: unknown; edit?: unknown }) {
  const carrier = Object.hasOwn(CARRIER_CODES, String(body.carrierCode)) ? String(body.carrierCode) : null;
  const trackingNo = String(body.trackingNo ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (!carrier) return fail("택배사를 선택해주세요.");
  if (!/^[0-9A-Z]{8,30}$/.test(trackingNo)) return fail("송장번호를 정확히 입력해주세요.");
  if (orders.some((o) => !isPaid(o) || o.canceled_at)) return fail("입금완료된 주문만 발송 처리할 수 있습니다.");
  if (new Set(orders.map((o) => `${o.activity_id}|${o.phone}`)).size > 1) return fail("같은 고객의 주문끼리만 한 송장으로 보낼 수 있습니다.");

  const edit = body.edit === true;
  const ids = orders.map((o) => o.id);
  let q = admin.from("live_form_orders").update({ carrier_code: carrier, tracking_no: trackingNo, ...(edit ? {} : { shipped_at: new Date().toISOString() }) }).in("id", ids);
  q = edit ? q.not("shipped_at", "is", null) : q.is("shipped_at", null);
  const { data, error } = await q.select("id");
  if (error) throw error;
  if (!data.length) return fail("다른 사람이 먼저 처리한 주문입니다. 새로고침해주세요.", 409);

  const first = orders[0];
  const item = `${first.product_name.slice(0, 40)}${orders.length > 1 ? ` 외 ${orders.length - 1}건` : ""}`;
  const sent = await sendSms([first.phone], `[아임모델 라이브] ${edit ? "송장번호가 변경되었습니다." : "주문하신 상품을 발송했습니다."}\n${item}\n${CARRIER_CODES[carrier]} ${trackingNo}`).catch((e) => {
    console.error("[shipOrders] 문자 실패", ids, e);
    return 0;
  });
  // 발송 처리는 유지하고 문자만 실패했다고 알린다
  return Response.json({ success: true, warning: sent ? undefined : "발송 처리는 됐지만 고객 문자는 보내지 못했습니다. 송장번호를 직접 알려주세요." });
}
