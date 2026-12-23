// ============================================================
// GET /api/crew/orders — 로그인한 크루 본인 방송(최근 14일 ~ 오늘)의 주문 현황
// 금액과 고객 정보(이름·연락처·주소)는 내려주지 않는다
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { CONFIRMED_STATUSES, isOrderOf } from "@/lib/external-activity";
import { loadFormOrders } from "@/lib/live-form-orders";
import { kstDate, toSheetRows } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const admin = createSupabaseAdmin();
    const since = new Date(Date.now() - 14 * 86400_000).toISOString();
    const { data: acts, error } = await admin
      .from("crew_external_activities")
      .select("id, crew_label, title, scheduled_at")
      .contains("crew_ids", [crew.id])
      .in("status", CONFIRMED_STATUSES)
      .gte("scheduled_at", since)
      .lte("scheduled_at", new Date(Date.now() + 86400_000).toISOString())
      .order("scheduled_at", { ascending: false });
    if (error) throw error;

    const [sheet, app] = await Promise.all([
      admin.from("external_live_orders").select("crew_label, broadcast_date, submitted_at, product_name, option_text, quantity, paid, shipped").gte("broadcast_date", kstDate(since)),
      loadFormOrders(admin, acts.map((a) => a.id)),
    ]);
    if (sheet.error) throw sheet.error;
    const all = [...sheet.data, ...toSheetRows(app)];
    return Response.json({
      success: true,
      data: acts.map((a) => ({
        id: a.id,
        title: a.title,
        crew_label: a.crew_label,
        scheduled_at: a.scheduled_at,
        orders: all
          .filter((o) => isOrderOf(o, a, kstDate(a.scheduled_at)))
          .map(({ submitted_at, product_name, option_text, quantity, paid, shipped }) => ({ submitted_at, product_name, option_text, quantity, paid, shipped }))
          .sort((x, y) => (y.submitted_at ?? "").localeCompare(x.submitted_at ?? "")),
      })),
    });
  } catch (err) {
    console.error("[GET /api/crew/orders]", err);
    return Response.json({ success: false, error: "주문 현황을 불러올 수 없습니다." }, { status: 500 });
  }
}
