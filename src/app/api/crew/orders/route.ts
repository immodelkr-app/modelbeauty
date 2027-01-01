// ============================================================
// GET /api/crew/orders — 로그인한 크루 본인 방송(최근 120일 ~ 오늘)의 주문내역
// PATCH /api/crew/orders — 본인 방송의 입금 전 주문만 { ids, action }
//   free_ship(free) 무료배송 표시 / send_card·send_cash(prices, total) 카드 링크·입금 안내 문자
// 고객 이름은 성만, 금액은 입금 전 주문의 상품값과 본인 정산금·차감만 내려준다. 연락처·주소는 내려주지 않는다. 입금완료·취소는 관리자만
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { loadCrewBroadcasts } from "@/lib/crew-broadcasts";
import { entriesByBroadcast } from "@/lib/crew-month";
import { CONFIRMED_STATUSES, isOrderOf } from "@/lib/external-activity";
import { CARD_MIN, crewActivityIds, loadFormOrders } from "@/lib/live-form-orders";
import { sendPayRequest, setFreeShip } from "@/lib/live-order-pay";
import { SHIP_FEE, isPaid, isReturned, kstDate, maskName, shipBearers, suggestAmount, type AppOrder } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });
const sameCustomer = (a: AppOrder, b: AppOrder) => a.activity_id === b.activity_id && a.phone === b.phone;
const isOpen = (o: AppOrder) => !isPaid(o) && !o.canceled_at;
/** 이 고객에게 이미 받았거나 보낸 주문이 있으면 무료배송은 관리자만 바꾼다 */
const canFree = (o: AppOrder, all: AppOrder[]) => !all.some((x) => sameCustomer(x, o) && (x.shipped_at || (isPaid(x) && !x.canceled_at)));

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

    const [app, mine] = await Promise.all([loadFormOrders(admin, acts.map((a) => a.id)), loadCrewBroadcasts(admin, crew.id)]);
    const entries = entriesByBroadcast(acts, mine.adjustments, mine.closings);
    // 정산 계산 기간(약 두 달)보다 오래된 방송은 null
    const settleOf = (id: string) => {
      const o = mine.broadcasts.find((b) => b.id === id)?.orders;
      return o ? { crewSales: o.crewSales, fee: o.myFee, hasSales: o.hasSales, entries: (entries.get(id) ?? []).map(({ id, entry_date, amount, reason }) => ({ id, entry_date, amount, reason })) } : null;
    };
    // 구글폼 주문에는 고객 이름이 없다. 1회 1000행 제한 때문에 나눠서 모두 읽는다
    const sheet = [];
    for (let from = 0; acts.length; from += 1000) {
      const { data: page, error: sErr } = await admin.from("external_live_orders").select("crew_label, broadcast_date, submitted_at, product_name, option_text, quantity, paid, shipped").gte("broadcast_date", kstDate(since)).order("id").range(from, from + 999);
      if (sErr) throw sErr;
      sheet.push(...page);
      if (page.length < 1000) break;
    }
    const bearers = shipBearers(app);
    const open = app.filter(isOpen).map((o) => {
      const ship = bearers.has(o.id) ? SHIP_FEE : 0;
      const amount = o.amount ?? suggestAmount(o, app, bearers);
      return {
        activity_id: o.activity_id, id: o.id,
        group: app.find((x) => isOpen(x) && sameCustomer(x, o))!.id, // 같은 고객 묶음 (연락처를 키로 내보내지 않음)
        name: `${[o.product_name, o.option_text].filter(Boolean).join(" ")} × ${o.quantity}`, customer: maskName(o.customer_name),
        ship, free: app.some((x) => x.free_ship && sameCustomer(x, o)), canFree: canFree(o, app),
        price: amount ? amount - ship : null, wantsCard: o.wants_card, linkSent: o.payment?.status === "pending",
      };
    });
    const all = [
      ...sheet.map((o) => ({ ...o, activity_id: undefined, customer: null })),
      ...app.filter((o) => !o.canceled_at).map((o) => ({
        activity_id: o.activity_id, crew_label: o.activity.crew_label, broadcast_date: null, submitted_at: o.created_at,
        product_name: o.product_name, option_text: o.option_text, quantity: o.quantity, paid: isPaid(o), shipped: !!o.shipped_at, customer: maskName(o.customer_name),
      })),
    ];
    return Response.json({
      success: true,
      cardMin: CARD_MIN,
      data: acts.map((a) => ({
        id: a.id,
        title: a.title,
        crew_label: a.crew_label,
        scheduled_at: a.scheduled_at,
        open: open.filter((o) => o.activity_id === a.id),
        settle: settleOf(a.id),
        canceled: app.filter((o) => o.activity_id === a.id && o.canceled_at).map((o) => ({ id: o.id, name: `${[o.product_name, o.option_text].filter(Boolean).join(" ")} × ${o.quantity}`, customer: maskName(o.customer_name), returned: isReturned(o), at: o.canceled_at })),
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

export async function PATCH(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const body = await request.json().catch(() => null);
    const ids: unknown[] = Array.isArray(body?.ids) ? [...new Set(body.ids)] : [];
    if (!ids.length) return fail("주문을 선택해주세요.");
    const admin = createSupabaseAdmin();
    const all = await loadFormOrders(admin, await crewActivityIds(admin, crew.id));
    const orders = all.filter((o) => ids.includes(o.id));
    if (orders.length !== ids.length) return fail("본인 방송의 주문만 처리할 수 있습니다. 새로고침해주세요.", 403);
    if (!orders.every(isOpen)) return fail("이미 입금되었거나 취소된 주문입니다. 새로고침해주세요.", 409);
    if (!orders.every((o) => sameCustomer(o, orders[0]))) return fail("같은 고객의 주문끼리만 보낼 수 있습니다.");

    if (body.action === "free_ship") {
      if (typeof body.free !== "boolean") return fail("잘못된 요청입니다.");
      if (!canFree(orders[0], all)) return fail("이미 입금된 주문이 있는 고객입니다. 무료배송은 관리자에게 요청해주세요.", 409);
      return await setFreeShip(admin, orders[0], body.free);
    }
    if (body.action !== "send_card" && body.action !== "send_cash") return fail("잘못된 요청입니다.");
    // 크루는 상품값만 보내고 택배비는 서버에서 더한다. 화면에서 본 합계와 다르면 보내지 않는다
    const bearers = shipBearers(all);
    const amounts = new Map<string, number>();
    for (const o of orders) {
      const price = body.prices?.[o.id];
      if (!Number.isInteger(price) || price < 1 || price > 100_000_000) return fail("상품값을 모두 입력해주세요.");
      amounts.set(o.id, price + (bearers.has(o.id) ? SHIP_FEE : 0));
    }
    if ([...amounts.values()].reduce((t, a) => t + a, 0) !== body.total) return fail("그 사이 택배비가 바뀌었습니다. 새로고침한 뒤 금액을 다시 확인해주세요.", 409);
    return await sendPayRequest(admin, orders, amounts, body.action, true);
  } catch (err) {
    console.error("[PATCH /api/crew/orders]", err);
    return fail("서버 오류가 발생했습니다.", 500);
  }
}
