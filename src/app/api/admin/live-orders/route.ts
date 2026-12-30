// ============================================================
// GET   /api/admin/live-orders?month=YYYY-MM — 그 달 방송의 주문서 목록 (1년 지난 방송은 보여주지 않음)
// POST  /api/admin/live-orders — 문자로 받은 주문 대신 입력 { activityId, ...주문 }
// PATCH /api/admin/live-orders — { action, items: [{ id, amount? }] }
//   pay(method) 입금·결제완료 (cash면 고객에게 입금 확인 문자) / send_card 카드 링크 문자 / send_cash 입금 안내 문자 / ship(carrierCode, trackingNo, 없으면 직접 전달) / unship / undo_pay / cancel / move(activityId, 입금 전 다른 방송으로) / address(address, 발송 전 배송지 수정) / return(발송 후 반품) / reject_return(reason, 크루 반품 신청 거절)
// ============================================================

import { after } from "next/server";
import { requireStaff } from "@/lib/auth-admin";
import { sendSms } from "@/lib/crew-notify";
import { smsFailText } from "@/lib/sms-error";
import { CONFIRMED_STATUSES } from "@/lib/external-activity";
import { CARD_MIN, crewSlug, loadFormOrders, orderNotice, parseOrder, type FormOrder } from "@/lib/live-form-orders";
import { isPaid, kstDate, paidText, shipNote } from "@/lib/live-order-sheet";
import { notifyCrewToShip, shipOrders } from "@/lib/live-order-ship";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { monthRange } from "@/lib/vendor-settlement";

type Admin = ReturnType<typeof createSupabaseAdmin>;
const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const yearAgo = () => new Date(Date.now() - 365 * 86400_000).toISOString();

export async function GET(request: Request) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const month = new URL(request.url).searchParams.get("month") ?? "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail("월 형식이 올바르지 않습니다.");
    const { start, end } = monthRange(month);
    const admin = createSupabaseAdmin();
    const [acts, notice, returns] = await Promise.all([
      admin.from("crew_external_activities").select("id, crew_label, crew_ids, title, scheduled_at")
        .in("status", CONFIRMED_STATUSES).gte("scheduled_at", yearAgo()).order("scheduled_at", { ascending: false }),
      orderNotice(admin),
      // 처리할 반품 신청은 다른 달 방송 것도 놓치지 않게 모두 가져온다
      admin.from("live_return_requests").select("order_id, reason, detail, created_at, crew:live_crews(nickname), order:live_form_orders!inner(activity:crew_external_activities(scheduled_at))")
        .is("withdrawn_at", null).is("rejected_at", null).is("order.canceled_at", null).order("created_at"),
    ]);
    if (acts.error) throw acts.error;
    if (returns.error) throw returns.error;
    const requests = returns.data as unknown as { order_id: string; reason: string; detail: string; created_at: string; crew: { nickname: string }; order: { activity: { scheduled_at: string } } }[];

    const links = new Map<string, string>();
    for (const a of acts.data) if (a.crew_ids?.length && !links.has(crewSlug(a.crew_ids))) links.set(crewSlug(a.crew_ids), a.crew_label);
    const inMonth = acts.data.filter((a) => Date.parse(a.scheduled_at) >= Date.parse(start) && Date.parse(a.scheduled_at) < Date.parse(end));
    return Response.json({
      success: true,
      data: {
        orders: await loadFormOrders(admin, inMonth.map((a) => a.id)),
        activities: inMonth.map(({ id, crew_label, title, scheduled_at }) => ({ id, crew_label, title, scheduled_at })),
        links: [...links].map(([slug, label]) => ({ slug, label })),
        notice,
        returns: requests.map(({ order, crew, ...r }) => ({ ...r, crew: crew.nickname, month: kstDate(order.activity.scheduled_at).slice(0, 7) })),
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/live-orders]", err);
    return fail("주문을 불러오지 못했습니다.", 500);
  }
}

export async function POST(request: Request) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json().catch(() => null);
    const { data, error: invalid } = parseOrder(body);
    if (!data) return fail(invalid);
    if (!UUID_RE.test(body.activityId ?? "")) return fail("방송을 선택해주세요.");
    const admin = createSupabaseAdmin();
    const { data: act, error: aErr } = await admin.from("crew_external_activities").select("id").eq("id", body.activityId).in("status", CONFIRMED_STATUSES).maybeSingle();
    if (aErr) throw aErr;
    if (!act) return fail("확정된 방송만 선택할 수 있습니다.");
    const { error } = await admin.from("live_form_orders").insert({ ...data, activity_id: act.id });
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/admin/live-orders]", err);
    return fail("주문을 저장하지 못했습니다.", 500);
  }
}

/** 아직 결제되지 않은 카드 링크를 닫는다. 그 사이 고객이 결제했으면 false → 이중 수금 방지 */
async function closeLinks(admin: Admin, orders: FormOrder[]) {
  const ids = [...new Set(orders.map((o) => o.payment_id).filter((v): v is string => !!v))];
  if (!ids.length) return true;
  const { error } = await admin.from("personal_payments").update({ status: "canceled" }).in("id", ids).eq("status", "pending");
  if (error) throw error;
  const { data, error: pErr } = await admin.from("personal_payments").select("id").in("id", ids).eq("status", "paid");
  if (pErr) throw pErr;
  return data.length === 0;
}

export async function PATCH(request: Request) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json().catch(() => null);
    const action = body?.action;
    const items: { id: string; amount?: number }[] = Array.isArray(body?.items) ? body.items : [];
    const ids = [...new Set(items.map((i) => i?.id))];
    if (!ids.length || ids.length !== items.length || ids.length > 100 || ids.some((id) => !UUID_RE.test(id ?? ""))) return fail("주문을 선택해주세요.");

    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("live_form_orders")
      .select("*, payment:personal_payments(status), activity:crew_external_activities(crew_label, title, scheduled_at)")
      .in("id", ids);
    if (error) throw error;
    const orders = data as unknown as FormOrder[];
    if (orders.length !== ids.length) return fail("주문을 찾을 수 없습니다. 새로고침해주세요.", 404);
    const now = new Date().toISOString();
    const update = async (values: Record<string, unknown>) => {
      const { error: uErr } = await admin.from("live_form_orders").update(values).in("id", ids);
      if (uErr) throw uErr;
      return Response.json({ success: true });
    };

    if (action === "ship" && body.trackingNo) return await shipOrders(admin, orders, body);
    if (action === "ship" || action === "unship") {
      if (orders.some((o) => !isPaid(o) || o.canceled_at)) return fail("입금완료된 주문만 발송 처리할 수 있습니다.");
      if (action === "ship" && orders.some((o) => o.shipped_at)) return fail("이미 발송 처리된 주문입니다. 새로고침해주세요.", 409);
      return await update({ shipped_at: action === "ship" ? now : null, carrier_code: null, tracking_no: null });
    }
    if (action === "address") {
      const address = typeof body.address === "string" ? body.address.trim() : "";
      if (!address || address.length > 300) return fail("주소를 300자 이내로 입력해주세요.");
      const { data: saved, error: sErr } = await admin.from("live_form_orders").update({ address }).in("id", ids).is("shipped_at", null).is("canceled_at", null).select("id");
      if (sErr) throw sErr;
      return saved.length === ids.length ? Response.json({ success: true }) : fail("이미 발송했거나 취소된 주문이 있습니다. 새로고침해주세요.", 409);
    }
    if (action === "free_ship") {
      // 택배비는 같은 방송·같은 고객에게 한 번이라 그 고객 주문 전체에 표시한다
      if (typeof body.free !== "boolean" || new Set(orders.map((o) => `${o.activity_id}|${o.phone}`)).size > 1) return fail("잘못된 요청입니다.");
      const { error: fErr } = await admin.from("live_form_orders").update({ free_ship: body.free }).eq("activity_id", orders[0].activity_id).eq("phone", orders[0].phone);
      if (fErr) throw fErr;
      return Response.json({ success: true });
    }
    if (action === "undo_pay") {
      if (orders.some((o) => o.payment?.status === "paid")) return fail("카드 링크로 결제된 주문은 개인결제 메뉴에서 환불해주세요.");
      if (orders.some((o) => o.shipped_at)) return fail("발송완료를 먼저 취소해주세요.");
      return await update({ paid_at: null, paid_method: null });
    }

    if (action === "return") {
      if (orders.some((o) => o.canceled_at)) return fail("이미 취소·반품된 주문입니다. 새로고침해주세요.", 409);
      if (orders.some((o) => !o.shipped_at)) return fail("발송한 주문만 반품 처리할 수 있습니다.");
      if (orders.some((o) => o.payment?.status === "paid")) return fail("카드 링크로 결제된 주문은 개인결제 메뉴에서 먼저 환불해주세요.");
      return await update({ canceled_at: now });
    }

    if (action === "reject_return") {
      const reason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (!reason || reason.length > 300) return fail("거절 이유를 적어주세요. (300자 이내)");
      if (orders.some((o) => o.canceled_at)) return fail("이미 취소·반품된 주문입니다. 새로고침해주세요.", 409);
      const { data: rejected, error: rErr } = await admin.from("live_return_requests").update({ rejected_at: now, reject_reason: reason }).in("order_id", ids).is("withdrawn_at", null).is("rejected_at", null).select("id");
      if (rErr) throw rErr;
      return rejected.length ? Response.json({ success: true }) : fail("크루가 취소했거나 이미 처리한 신청입니다. 새로고침해주세요.", 409);
    }

    // 이하 미입금 주문만
    if (orders.some((o) => o.canceled_at)) return fail("취소된 주문이 있습니다. 새로고침해주세요.", 409);
    if (orders.some(isPaid)) return fail("이미 입금완료된 주문이 있습니다. 새로고침해주세요.", 409);

    if (action === "cancel") {
      if (!(await closeLinks(admin, orders))) return fail("방금 카드로 결제된 주문입니다. 새로고침해주세요.", 409);
      return await update({ canceled_at: now });
    }

    if (action === "move") {
      if (!UUID_RE.test(body.activityId ?? "")) return fail("옮길 방송을 선택해주세요.");
      const { data: act, error: aErr } = await admin.from("crew_external_activities").select("id").eq("id", body.activityId).in("status", CONFIRMED_STATUSES).maybeSingle();
      if (aErr) throw aErr;
      if (!act) return fail("확정된 방송으로만 옮길 수 있습니다.");
      const { data: moved, error: mErr } = await admin.from("live_form_orders").update({ activity_id: act.id }).in("id", ids).is("paid_at", null).is("canceled_at", null).select("id");
      if (mErr) throw mErr;
      return moved.length === ids.length ? Response.json({ success: true }) : fail("그 사이 처리된 주문이 있습니다. 새로고침해주세요.", 409);
    }

    if (!["pay", "send_card", "send_cash"].includes(action)) return fail("잘못된 요청입니다.");
    const amountOf = new Map(items.map((i) => [i.id, i.amount]));
    if ([...amountOf.values()].some((a) => !Number.isInteger(a) || a! < 1 || a! > 100_000_000)) return fail("금액을 모두 입력해주세요.");
    const total = [...amountOf.values()].reduce<number>((t, a) => t + a!, 0);
    if (action === "pay" && body.method !== "cash" && body.method !== "card") return fail("결제 방법이 올바르지 않습니다.");

    const sms = action !== "pay";
    if (sms && new Set(orders.map((o) => `${o.activity_id}|${o.phone}`)).size > 1) return fail("같은 고객의 주문끼리만 보낼 수 있습니다.");
    if (action === "send_card" && total < CARD_MIN) return fail("카드결제는 10만원 이상부터 가능합니다.");
    if (action === "send_cash" && total >= CARD_MIN && orders.some((o) => o.wants_card)) return fail("카드 결제를 원한 고객입니다. 카드 링크를 보내주세요.");
    const notice = action === "send_cash" ? await orderNotice(admin) : "";
    if (action === "send_cash" && !notice) return fail("입금 계좌 안내를 먼저 저장해주세요.");

    const first = orders[0];
    const note = sms ? shipNote(orders, await loadFormOrders(admin, [first.activity_id])) : "";

    if (!(await closeLinks(admin, orders))) return fail("방금 카드로 결제된 주문입니다. 새로고침해주세요.", 409);

    const summary = `${first.product_name.slice(0, 40)}${orders.length > 1 ? ` 외 ${orders.length - 1}건` : ""}`;
    let paymentId: string | null = null;
    if (action === "send_card") {
      const { data: pp, error: ppErr } = await admin
        .from("personal_payments")
        .insert({ title: `${first.activity.crew_label.slice(0, 30)} · ${summary}`, amount: total, admin_memo: "라이브 주문서 카드결제", customer_name: first.customer_name, customer_phone: first.phone, address: first.address })
        .select("id")
        .single();
      if (ppErr) throw ppErr;
      paymentId = pp.id;
    }

    const results = await Promise.all(ids.map((id) =>
      admin.from("live_form_orders")
        .update({ amount: amountOf.get(id), payment_id: paymentId, ...(action === "pay" ? { paid_at: now, paid_method: body.method } : {}) })
        .eq("id", id).is("paid_at", null).is("canceled_at", null).select("id")
    ));
    if (results.some((r) => r.error || !r.data?.length)) {
      if (paymentId) await admin.from("personal_payments").update({ status: "canceled" }).eq("id", paymentId).eq("status", "pending");
      console.error("[PATCH /api/admin/live-orders] 일부 저장 실패", ids, results.map((r) => r.error));
      return fail("일부 주문이 저장되지 않았습니다. 새로고침 후 다시 확인해주세요.", 409);
    }
    if (!sms) {
      after(() => notifyCrewToShip(admin, ids));
      if (body.method !== "cash") return Response.json({ success: true });
      // 문자가 실패해도 입금완료는 유지하고 화면에 알린다
      const totals = new Map<string, number>();
      for (const o of orders) totals.set(o.phone, (totals.get(o.phone) ?? 0) + amountOf.get(o.id)!);
      let warning: string | undefined;
      for (const [phone, sum] of totals) {
        const sent = await sendSms([phone], paidText(sum)).catch((e) => { console.error("[PATCH /api/admin/live-orders] 입금 확인 문자 실패", e); return 0; });
        if (!sent) warning = "입금완료로 처리했지만 고객에게 입금 확인 문자를 보내지 못했습니다. 필요하면 직접 알려주세요.";
      }
      return Response.json({ success: true, warning });
    }

    const text = action === "send_card"
      ? `[아임모델 라이브] ${summary}\n결제 금액: ${total.toLocaleString()}원${note}\n아래 링크에서 카드로 결제해주세요.\nhttps://www.modelbeauty.kr/pay/${paymentId}`
      : `[아임모델 라이브] ${summary}\n입금하실 금액: ${total.toLocaleString()}원${note}\n${first.wants_card && total < CARD_MIN ? "카드결제는 10만원 이상부터 가능하여 계좌입금으로 부탁드립니다.\n" : ""}${notice}`;
    let failText = smsFailText(null);
    const sent = await sendSms([first.phone], text).catch((e) => {
      console.error("[PATCH /api/admin/live-orders] 문자 실패", e);
      failText = smsFailText(e);
      return 0;
    });
    if (!sent) {
      // 고객이 받지 못한 링크는 닫아 둔다 (금액은 저장된 채로 다시 보내기 가능)
      if (paymentId) await admin.from("personal_payments").update({ status: "canceled" }).eq("id", paymentId).eq("status", "pending");
      return fail(failText, 502);
    }
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/admin/live-orders]", err);
    return fail("서버 오류가 발생했습니다.", 500);
  }
}
