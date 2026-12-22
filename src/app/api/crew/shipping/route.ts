// ============================================================
// GET   /api/crew/shipping — 로그인한 크루 본인 방송의 입금완료 주문 (최근 120일, 금액 제외)
// PATCH /api/crew/shipping — 송장 입력 { ids, carrierCode, trackingNo, edit? }
// 금액·입금·취소는 관리자만 처리한다
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { CONFIRMED_STATUSES } from "@/lib/external-activity";
import { loadFormOrders } from "@/lib/live-form-orders";
import { crewCustomer, isPaid } from "@/lib/live-order-sheet";
import { shipOrders } from "@/lib/live-order-ship";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

async function crewOrders(admin: ReturnType<typeof createSupabaseAdmin>, crewId: string) {
  // 삭제된 크루는 고객 정보를 볼 수 없다
  const { data: active, error: cErr } = await admin.from("live_crews").select("id").eq("id", crewId).is("deleted_at", null).maybeSingle();
  if (cErr) throw cErr;
  if (!active) return [];
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id")
    .contains("crew_ids", [crewId])
    .in("status", CONFIRMED_STATUSES)
    .gte("scheduled_at", new Date(Date.now() - 120 * 86400_000).toISOString());
  if (error) throw error;
  return (await loadFormOrders(admin, data.map((a) => a.id))).filter((o) => isPaid(o) && !o.canceled_at);
}

export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const orders = await crewOrders(createSupabaseAdmin(), crew.id);
    return Response.json({
      success: true,
      data: orders.map((o) => ({
        id: o.id,
        group: orders.find((x) => x.activity_id === o.activity_id && x.phone === o.phone)!.id, // 같은 고객 묶음 (연락처를 키로 내보내지 않음)
        product_name: o.product_name,
        option_text: o.option_text,
        quantity: o.quantity,
        shipped_at: o.shipped_at,
        carrier_code: o.carrier_code,
        tracking_no: o.tracking_no,
        customer: crewCustomer(o),
        broadcast: { title: o.activity.title, scheduled_at: o.activity.scheduled_at },
      })),
    });
  } catch (err) {
    console.error("[GET /api/crew/shipping]", err);
    return fail("배송 정보를 불러올 수 없습니다.", 500);
  }
}

export async function PATCH(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const body = await request.json().catch(() => null);
    const ids: unknown[] = Array.isArray(body?.ids) ? [...new Set(body.ids)] : [];
    if (!ids.length) return fail("주문을 선택해주세요.");
    const admin = createSupabaseAdmin();
    const orders = (await crewOrders(admin, crew.id)).filter((o) => ids.includes(o.id));
    if (orders.length !== ids.length) return fail("본인 방송의 입금완료 주문만 처리할 수 있습니다. 새로고침해주세요.", 403);
    return await shipOrders(admin, orders, body);
  } catch (err) {
    console.error("[PATCH /api/crew/shipping]", err);
    return fail("서버 오류가 발생했습니다.", 500);
  }
}
