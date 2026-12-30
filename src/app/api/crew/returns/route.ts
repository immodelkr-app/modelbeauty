// ============================================================
// GET    /api/crew/returns — 본인 방송의 반품 신청 목록 + 신청할 수 있는 입금완료 주문 (최근 120일, 금액 제외)
// POST   /api/crew/returns — 신청 { orderId, reason, detail }
// DELETE /api/crew/returns — 접수 상태인 신청 취소 { id }
// 환불·매출 반영은 관리자가 /admin/live-orders 에서 처리한다
// ============================================================

import { after } from "next/server";
import { getCrew } from "@/lib/auth-crew";
import { adminPushTokens, pushTokens } from "@/lib/crew-notify";
import { UUID_RE } from "@/lib/crew-referral";
import { crewActivityIds, crewPaidOrders } from "@/lib/live-form-orders";
import { RETURN_REASONS, crewCustomer, returnState } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type Admin = ReturnType<typeof createSupabaseAdmin>;
interface Row {
  id: string; order_id: string; reason: string; detail: string; created_at: string; withdrawn_at: string | null; rejected_at: string | null; reject_reason: string | null;
  order: { product_name: string; option_text: string | null; quantity: number; customer_name: string; phone: string; address: string; shipped_at: string | null; canceled_at: string | null; activity: { title: string; scheduled_at: string } };
}
const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

// 공동 방송은 함께 나온 크루의 신청도 보인다
async function crewRequests(admin: Admin, crewId: string) {
  const ids = await crewActivityIds(admin, crewId);
  if (!ids.length) return [];
  const { data, error } = await admin
    .from("live_return_requests")
    .select("id, order_id, reason, detail, created_at, withdrawn_at, rejected_at, reject_reason, order:live_form_orders!inner(product_name, option_text, quantity, customer_name, phone, address, shipped_at, canceled_at, activity:crew_external_activities(title, scheduled_at))")
    .in("order.activity_id", ids)
    .is("withdrawn_at", null)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as unknown as Row[];
}

export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const admin = createSupabaseAdmin();
    const [requests, orders] = await Promise.all([crewRequests(admin, crew.id), crewPaidOrders(admin, crew.id)]);
    const open = new Set(requests.filter((r) => returnState(r, r.order) === "requested").map((r) => r.order_id));
    return Response.json({
      success: true,
      data: {
        requests: requests.map(({ id, reason, detail, created_at, reject_reason, order, ...r }) => ({
          id, reason, detail, created_at, reject_reason, state: returnState(r, order),
          product_name: order.product_name, option_text: order.option_text, quantity: order.quantity, customer: crewCustomer(order).name, broadcast: order.activity,
        })),
        orders: orders.filter((o) => !open.has(o.id)).map((o) => ({
          id: o.id, activity_id: o.activity_id, product_name: o.product_name, option_text: o.option_text, quantity: o.quantity, shipped: !!o.shipped_at,
          customer: crewCustomer(o).name, broadcast: { title: o.activity.title, scheduled_at: o.activity.scheduled_at },
        })),
      },
    });
  } catch (err) {
    console.error("[GET /api/crew/returns]", err);
    return fail("반품 신청을 불러올 수 없습니다.", 500);
  }
}

export async function POST(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const body = await request.json().catch(() => null);
    const reason = String(body?.reason ?? "");
    const detail = typeof body?.detail === "string" ? body.detail.trim() : "";
    if (!Object.hasOwn(RETURN_REASONS, reason)) return fail("사유를 선택해주세요.");
    if (!detail || detail.length > 500) return fail("내용을 적어주세요. (500자 이내)");
    const admin = createSupabaseAdmin();
    const order = (await crewPaidOrders(admin, crew.id)).find((o) => o.id === body?.orderId);
    if (!order) return fail("본인 방송의 입금완료 주문만 신청할 수 있습니다. 새로고침해주세요.", 403);

    const { error } = await admin.from("live_return_requests").insert({ order_id: order.id, crew_id: crew.id, reason, detail });
    if (error?.code === "23505") return fail("이미 신청한 주문입니다. 새로고침해주세요.", 409);
    if (error) throw error;
    // 알림이 실패해도 신청은 유지된다
    after(async () => {
      try {
        await pushTokens(admin, await adminPushTokens(admin), {
          title: "↩️ 반품·환불 신청이 있습니다",
          body: `${crew.nickname} · ${order.product_name.slice(0, 40)} · ${RETURN_REASONS[reason as keyof typeof RETURN_REASONS]}`,
          linkUrl: "https://www.modelbeauty.kr/admin/live-orders",
        });
      } catch (e) {
        console.error("[POST /api/crew/returns] 알림 실패", e);
      }
    });
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/crew/returns]", err);
    return fail("신청하지 못했습니다. 잠시 후 다시 시도해주세요.", 500);
  }
}

export async function DELETE(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { id } = (await request.json().catch(() => null)) ?? {};
    if (!UUID_RE.test(id ?? "")) return fail("신청을 선택해주세요.");
    const admin = createSupabaseAdmin();
    const mine = (await crewRequests(admin, crew.id)).find((r) => r.id === id);
    if (!mine || returnState(mine, mine.order) !== "requested") return fail("이미 처리된 신청입니다. 새로고침해주세요.", 409);
    const { data, error } = await admin.from("live_return_requests").update({ withdrawn_at: new Date().toISOString() }).eq("id", id).is("withdrawn_at", null).is("rejected_at", null).select("id");
    if (error) throw error;
    return data.length ? Response.json({ success: true }) : fail("이미 처리된 신청입니다. 새로고침해주세요.", 409);
  } catch (err) {
    console.error("[DELETE /api/crew/returns]", err);
    return fail("취소하지 못했습니다. 잠시 후 다시 시도해주세요.", 500);
  }
}
