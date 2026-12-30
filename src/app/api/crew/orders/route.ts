// ============================================================
// GET /api/crew/orders — 로그인한 크루 본인 방송(최근 120일 ~ 오늘)의 주문내역
// 고객 이름은 성만 내려주고, 금액·연락처·주소는 내려주지 않는다
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { CONFIRMED_STATUSES, isOrderOf } from "@/lib/external-activity";
import { loadFormOrders } from "@/lib/live-form-orders";
import { isPaid, kstDate, maskName } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const admin = createSupabaseAdmin();
    const since = new Date(Date.now() - 120 * 86400_000).toISOString();
    const { data: acts, error } = await admin
      .from("crew_external_activities")
      .select("id, crew_label, title, scheduled_at")
      .contains("crew_ids", [crew.id])
      .in("status", CONFIRMED_STATUSES)
      .gte("scheduled_at", since)
      .lte("scheduled_at", new Date(Date.now() + 86400_000).toISOString())
      .order("scheduled_at", { ascending: false });
    if (error) throw error;

    const app = await loadFormOrders(admin, acts.map((a) => a.id));
    // 구글폼 주문에는 고객 이름이 없다. 1회 1000행 제한 때문에 나눠서 모두 읽는다
    const sheet = [];
    for (let from = 0; acts.length; from += 1000) {
      const { data: page, error: sErr } = await admin.from("external_live_orders").select("crew_label, broadcast_date, submitted_at, product_name, option_text, quantity, paid, shipped").gte("broadcast_date", kstDate(since)).order("id").range(from, from + 999);
      if (sErr) throw sErr;
      sheet.push(...page);
      if (page.length < 1000) break;
    }
    const all = [
      ...sheet.map((o) => ({ ...o, activity_id: undefined, customer: null })),
      ...app.filter((o) => !o.canceled_at).map((o) => ({
        activity_id: o.activity_id, crew_label: o.activity.crew_label, broadcast_date: null, submitted_at: o.created_at,
        product_name: o.product_name, option_text: o.option_text, quantity: o.quantity, paid: isPaid(o), shipped: !!o.shipped_at, customer: maskName(o.customer_name),
      })),
    ];
    return Response.json({
      success: true,
      data: acts.map((a) => ({
        id: a.id,
        title: a.title,
        crew_label: a.crew_label,
        scheduled_at: a.scheduled_at,
        orders: all
          .filter((o) => isOrderOf(o, a, kstDate(a.scheduled_at)))
          .map(({ submitted_at, product_name, option_text, quantity, paid, shipped, customer }) => ({ submitted_at, product_name, option_text, quantity, paid, shipped, customer }))
          .sort((x, y) => (y.submitted_at ?? "").localeCompare(x.submitted_at ?? "")),
      })),
    });
  } catch (err) {
    console.error("[GET /api/crew/orders]", err);
    return Response.json({ success: false, error: "주문내역을 불러올 수 없습니다." }, { status: 500 });
  }
}
