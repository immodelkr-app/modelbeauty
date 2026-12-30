// 라이브 주문서 결제 요청 — 관리자(/admin/live-orders)와 크루(/crew/orders)가 함께 쓴다

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendSms } from "@/lib/crew-notify";
import { CARD_MIN, loadFormOrders, orderNotice, type FormOrder } from "@/lib/live-form-orders";
import { freeShipDiff, isPaid, shipNote } from "@/lib/live-order-sheet";
import { smsFailText } from "@/lib/sms-error";

type Admin = ReturnType<typeof createSupabaseAdmin>;
const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });
const JUST_PAID = "방금 카드로 결제된 주문입니다. 새로고침해주세요.";

/** 아직 결제되지 않은 카드 링크를 닫는다. 그 사이 고객이 결제했으면 false → 이중 수금 방지 */
export async function closeLinks(admin: Admin, orders: FormOrder[]) {
  const ids = [...new Set(orders.map((o) => o.payment_id).filter((v): v is string => !!v))];
  if (!ids.length) return true;
  const { error } = await admin.from("personal_payments").update({ status: "canceled" }).in("id", ids).eq("status", "pending");
  if (error) throw error;
  const { data, error: pErr } = await admin.from("personal_payments").select("id").in("id", ids).eq("status", "paid");
  if (pErr) throw pErr;
  return data.length === 0;
}

/** 무료배송(크루 부담) 표시. 택배비는 같은 방송·같은 고객에게 한 번이라 그 고객 주문 전체에 표시하고, 금액이 달라지는 카드 링크는 닫는다 */
export async function setFreeShip(admin: Admin, target: FormOrder, free: boolean) {
  const all = await loadFormOrders(admin, [target.activity_id]);
  const same = all.filter((o) => o.phone === target.phone);
  const diffs = freeShipDiff(all, target, free);
  if (diffs.length && !(await closeLinks(admin, same.filter((o) => !isPaid(o) && !o.canceled_at)))) return fail(JUST_PAID, 409);
  const { error } = await admin.from("live_form_orders").update({ free_ship: free }).eq("activity_id", target.activity_id).eq("phone", target.phone);
  if (error) throw error;
  for (const d of diffs) {
    if (d.amount == null) continue;
    const { error: aErr } = await admin.from("live_form_orders").update({ amount: d.amount }).eq("id", d.id).is("paid_at", null);
    if (aErr) throw aErr;
  }
  return Response.json({ success: true });
}

/** 한 고객의 미입금 주문 금액을 저장하고 카드 링크 또는 입금 안내 문자를 보낸다. amounts = 택배비를 더한 받을 금액, byCrew = 크루가 보냄 */
export async function sendPayRequest(admin: Admin, orders: FormOrder[], amounts: Map<string, number>, action: "send_card" | "send_cash", byCrew = false) {
  if (new Set(orders.map((o) => `${o.activity_id}|${o.phone}`)).size > 1) return fail("같은 고객의 주문끼리만 보낼 수 있습니다.");
  const total = [...amounts.values()].reduce((t, a) => t + a, 0);
  if (action === "send_card" && total < CARD_MIN) return fail("카드결제는 10만원 이상부터 가능합니다.");
  if (action === "send_cash" && total >= CARD_MIN && orders.some((o) => o.wants_card)) return fail("카드 결제를 원한 고객입니다. 카드 링크를 보내주세요.");
  const notice = action === "send_cash" ? await orderNotice(admin) : "";
  if (action === "send_cash" && !notice) return fail("입금 계좌 안내를 먼저 저장해주세요.");

  const first = orders[0];
  const note = shipNote(orders, await loadFormOrders(admin, [first.activity_id]));
  if (!(await closeLinks(admin, orders))) return fail(JUST_PAID, 409);

  const summary = `${first.product_name.slice(0, 40)}${orders.length > 1 ? ` 외 ${orders.length - 1}건` : ""}`;
  let paymentId: string | null = null;
  if (action === "send_card") {
    const { data: pp, error: ppErr } = await admin
      .from("personal_payments")
      .insert({ title: `${first.activity.crew_label.slice(0, 30)} · ${summary}`, amount: total, admin_memo: `라이브 주문서 카드결제${byCrew ? " (크루가 보냄)" : ""}`, customer_name: first.customer_name, customer_phone: first.phone, address: first.address })
      .select("id")
      .single();
    if (ppErr) throw ppErr;
    paymentId = pp.id;
  }
  const dropLink = async () => { if (paymentId) await admin.from("personal_payments").update({ status: "canceled" }).eq("id", paymentId).eq("status", "pending"); };

  const results = await Promise.all(orders.map((o) => {
    const q = admin.from("live_form_orders").update({ amount: amounts.get(o.id), payment_id: paymentId }).eq("id", o.id).is("paid_at", null).is("canceled_at", null);
    // 관리자와 크루가 동시에 보내면 늦은 쪽을 막는다 (결제 가능한 링크가 두 개 생기지 않게)
    return (o.payment_id ? q.eq("payment_id", o.payment_id) : q.is("payment_id", null)).select("id");
  }));
  if (results.some((r) => r.error || !r.data?.length)) {
    await dropLink();
    console.error("[sendPayRequest] 일부 저장 실패", orders.map((o) => o.id), results.map((r) => r.error));
    return fail("일부 주문이 저장되지 않았습니다. 새로고침 후 다시 확인해주세요.", 409);
  }

  const text = action === "send_card"
    ? `[아임모델 라이브] ${summary}\n결제 금액: ${total.toLocaleString()}원${note}\n아래 링크에서 카드로 결제해주세요.\nhttps://www.modelbeauty.kr/pay/${paymentId}`
    : `[아임모델 라이브] ${summary}\n입금하실 금액: ${total.toLocaleString()}원${note}\n${first.wants_card && total < CARD_MIN ? "카드결제는 10만원 이상부터 가능하여 계좌입금으로 부탁드립니다.\n" : ""}${notice}`;
  let failText = smsFailText(null);
  const sent = await sendSms([first.phone], text).catch((e) => {
    console.error("[sendPayRequest] 문자 실패", e);
    failText = smsFailText(e);
    return 0;
  });
  if (!sent) {
    // 고객이 받지 못한 링크는 닫아 둔다 (금액은 저장된 채로 다시 보내기 가능)
    await dropLink();
    return fail(byCrew ? "문자를 보내지 못했습니다. 관리자에게 알려주세요." : failText, 502);
  }
  return Response.json({ success: true });
}
