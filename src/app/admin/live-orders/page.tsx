"use client";

// ============================================================
// /admin/live-orders — 라이브 주문서: 금액 입력 → 입금완료/카드 링크 → 발송
// 같은 방송·같은 연락처 주문은 한 묶음으로 처리한다
// ============================================================

import { useCallback, useEffect, useState } from "react";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import ShipForm from "@/components/live/ShipForm";
import { CARRIER_CODES } from "@/lib/sweettracker";
import { RETURN_REASONS, SHIP_FEE, isFullAddress, isPaid, isReturned, kstDate, shipBearers, suggestAmount } from "@/lib/live-order-sheet";
import type { FormOrder } from "@/lib/live-form-orders";

const CARD_MIN = 100_000;
const TABS = { unpaid: "입금 확인할 주문", unshipped: "발송할 주문", returns: "반품 신청", all: "전체", canceled: "취소·반품" } as const;
type Tab = keyof typeof TABS;
interface Data {
  orders: FormOrder[];
  activities: { id: string; crew_label: string; title: string; scheduled_at: string }[];
  links: { slug: string; label: string }[];
  notice: string;
  returns: { order_id: string; reason: keyof typeof RETURN_REASONS; detail: string; created_at: string; crew: string; month: string }[];
}
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const orderInTab = (o: FormOrder, tab: Exclude<Tab, "returns">) =>
  tab === "canceled" ? !!o.canceled_at : !o.canceled_at && (tab === "all" || (tab === "unpaid" ? !isPaid(o) : isPaid(o) && !o.shipped_at));

export default function AdminLiveOrdersPage() {
  const [month, setMonth] = useState(() => kstDate(new Date().toISOString()).slice(0, 7));
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>("unpaid");
  const [activityId, setActivityId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch(`/api/admin/live-orders?month=${month}`)).json();
      if (!d.success) return alert(d.error);
      setData(d.data);
      setNotice(d.data.notice);
    } catch {
      alert("주문을 불러오지 못했습니다. 인터넷 연결을 확인해주세요.");
    }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  if (!data) return <p>불러오는 중...</p>;

  // 입력 중인 금액도 바로 반영해 같은 상품의 다음 주문이 자동으로 채워지게 한다
  const parse = (v: string) => Number(v.replace(/\D/g, "")) || null;
  // 입력칸(drafts)은 상품값만, 저장·문자·결제 금액(amount)은 택배비를 더한 값
  const bearers = shipBearers(data.orders);
  const shipFee = (o: FormOrder) => (bearers.has(o.id) ? SHIP_FEE : 0);
  const drafted = (o: FormOrder) => { const price = parse(drafts[o.id]); return price && price + shipFee(o); };
  const orders = data.orders.map((o) => (o.id in drafts ? { ...o, amount: drafted(o) } : o));
  const amountOf = (o: FormOrder) => (o.id in drafts ? drafted(o) : o.amount ?? suggestAmount(o, orders, bearers));
  const priceText = (o: FormOrder) => { const amount = amountOf(o); return o.id in drafts ? drafts[o.id] : amount ? (amount - shipFee(o)).toLocaleString("ko-KR") : ""; };

  const returnOf = new Map(data.returns.map((r) => [r.order_id, r]));
  const inTab = (o: FormOrder, t: Tab) => (t === "returns" ? returnOf.has(o.id) : orderInTab(o, t));
  const otherReturns = new Map<string, number>(); // 다른 달 방송의 반품 신청
  for (const r of data.returns) if (r.month !== month) otherReturns.set(r.month, (otherReturns.get(r.month) ?? 0) + 1);

  const scoped = orders.filter((o) => !activityId || o.activity_id === activityId);
  const groups = new Map<string, FormOrder[]>();
  for (const o of scoped.filter((x) => inTab(x, tab))) {
    const key = `${o.activity_id}|${o.phone}`;
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }

  async function act(list: FormOrder[], action: string, extra: { method?: "cash" | "card"; activityId?: string; address?: string; carrierCode?: string; trackingNo?: string; reason?: string; free?: boolean } = {}, question?: string) {
    if (question && !confirm(question)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/live-orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra, items: list.map((o) => ({ id: o.id, amount: amountOf(o) ?? undefined })) }),
      });
      const d = await res.json();
      if (d.warning) alert(d.warning);
      if (!d.success) alert(d.error);
      else setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !list.some((o) => o.id === id))));
      await load();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 처리됐는지 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }

  function editAddress(list: FormOrder[]) {
    const address = prompt(`${list[0].customer_name}님의 배송지를 고쳐주세요.${list.length > 1 ? ` (주문 ${list.length}건에 함께 적용)` : ""}`, list[0].address)?.trim();
    if (address) act(list, "address", { address });
  }

  function rejectReturn(o: FormOrder) {
    const reason = prompt("거절 이유를 적어주세요. 크루 화면에 그대로 보입니다.")?.trim();
    if (reason) act([o], "reject_return", { reason });
  }

  async function saveNotice() {
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: "live_order_notice", value: notice.trim() || null }),
    });
    alert(res.ok ? "입금 안내를 저장했습니다." : "저장하지 못했습니다. 대표 관리자 계정만 바꿀 수 있습니다.");
    if (res.ok) load();
  }

  async function copy(slug: string) {
    await navigator.clipboard.writeText(`https://www.modelbeauty.kr/live-order${slug && `/${slug}`}`);
    setCopied(slug);
    setTimeout(() => setCopied(null), 2000);
  }

  async function excel() {
    const XLSX = await import("xlsx");
    const rows = scoped.filter((o) => inTab(o, tab)).map((o) => ({
      방송날짜: kstDate(o.activity.scheduled_at), 크루: o.activity.crew_label, 상품: o.product_name, 옵션: o.option_text ?? "", 수량: o.quantity,
      이름: o.customer_name, 입금자명: o.depositor_name ?? "", 연락처: o.phone, 주소: o.address,
      결제방법: o.wants_card ? "카드 희망" : "현금", 금액: o.amount ?? "", 입금: isPaid(o) ? "완료" : "", 발송: o.shipped_at ? "완료" : "", 택배사: CARRIER_CODES[o.carrier_code ?? ""] ?? "", 송장번호: o.tracking_no ?? "", 무료배송: o.free_ship ? "크루 부담" : "",
    }));
    if (!rows.length) return alert("내려받을 주문이 없습니다.");
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "주문");
    XLSX.writeFile(wb, `라이브주문_${month}_${TABS[tab]}.xlsx`);
  }

  const activityText = (a: Data["activities"][number]) => `${kstDate(a.scheduled_at).slice(5)} ${a.crew_label} · ${a.title.slice(0, 25)}`;

  return (
    <div>
      <div className="admin-card" style={{ padding: "1rem", marginBottom: "1rem" }}>
        <b>크루별 고정 주문 링크</b>
        <p style={{ color: "#6b7280", fontSize: "0.85rem", margin: "0.25rem 0 0.75rem" }}>
          방송 종료 2시간 뒤까지 그 방송 주문을 받고, 이후 다음 확정 방송으로 자동으로 바뀝니다. 한 방송에는 구글폼과 앱 주문서 중 하나만 사용하세요. 통합 주문서는 고객이 오늘 방송, 7일 안의 예정 방송, 끝난 지 7일 안의 지난 방송 중에서 직접 고릅니다.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
          {[{ slug: "", label: "통합 주문서" }, ...data.links].map((l) => (
            <span key={l.slug} style={{ display: "inline-flex", gap: 4 }}>
              <button className="admin-btn admin-btn-secondary admin-btn-sm" onClick={() => copy(l.slug)}>{copied === l.slug ? "복사됨 ✓" : `🔗 ${l.label} 링크 복사`}</button>
              <a className="admin-btn admin-btn-ghost admin-btn-sm" href={`/live-order${l.slug && `/${l.slug}`}`} target="_blank" rel="noreferrer">열기</a>
            </span>
          ))}
        </div>
        <label htmlFor="lo-notice" style={{ display: "block", fontWeight: 600, margin: "1rem 0 0.25rem" }}>입금 계좌 안내 (주문 완료 화면과 안내 문자에 나옵니다)</label>
        <textarea id="lo-notice" className="admin-input" rows={2} maxLength={300} value={notice} onChange={(e) => setNotice(e.target.value)} placeholder="예: ○○은행 000-0000-0000 예금주" />
        <button className="admin-btn admin-btn-secondary admin-btn-sm" style={{ marginTop: 6 }} disabled={notice.trim() === data.notice} onClick={saveNotice}>안내 저장</button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.75rem" }}>
        <input className="admin-input" style={{ width: "auto" }} type="month" aria-label="방송 월" value={month} onChange={(e) => { if (e.target.value) { setActivityId(""); setMonth(e.target.value); } }} />
        <select className="admin-input" style={{ width: "auto", maxWidth: "100%" }} aria-label="방송 선택" value={activityId} onChange={(e) => setActivityId(e.target.value)}>
          <option value="">이 달 방송 전체</option>
          {data.activities.map((a) => <option key={a.id} value={a.id}>{activityText(a)}</option>)}
        </select>
        <button className="admin-btn admin-btn-secondary" onClick={load}>새로고침</button>
        <button className="admin-btn admin-btn-secondary" onClick={excel}>엑셀 받기</button>
        <button className="admin-btn admin-btn-primary" onClick={() => setAdding(!adding)}>{adding ? "닫기" : "+ 문자 주문 추가"}</button>
      </div>

      {adding && (
        <div className="admin-card" style={{ padding: "1rem", marginBottom: "1rem", maxWidth: 520 }}>
          {activityId ? <LiveOrderForm key={activityId} activityId={activityId} manual onSaved={load} /> : "위에서 방송을 먼저 선택해주세요."}
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.75rem" }}>
        {(Object.keys(TABS) as Tab[]).map((t) => (
          <button key={t} aria-pressed={tab === t} className={`admin-btn admin-btn-sm ${tab === t ? "admin-btn-primary" : "admin-btn-secondary"}`} onClick={() => setTab(t)}>
            {TABS[t]} {scoped.filter((o) => inTab(o, t)).length}
          </button>
        ))}
      </div>

      {[...otherReturns].map(([m, n]) => (
        <button key={m} className="admin-btn admin-btn-secondary admin-btn-sm" style={{ margin: "0 0.5rem 0.75rem 0" }} onClick={() => { setActivityId(""); setMonth(m); setTab("returns"); }}>↩️ {Number(m.slice(5))}월 방송 반품 신청 {n}건 보기</button>
      ))}

      {!groups.size && <div className="admin-card" style={{ padding: "2rem", textAlign: "center", color: "#6b7280" }}>해당하는 주문이 없습니다.</div>}
      {[...groups].map(([key, list]) => {
        const c = list[0];
        const open = list.filter((o) => !o.canceled_at && !isPaid(o));
        const total = open.reduce((t, o) => t + (amountOf(o) ?? 0), 0);
        const ready = open.length > 0 && open.every((o) => amountOf(o));
        const toShip = list.filter((o) => !o.canceled_at && isPaid(o) && !o.shipped_at);
        const editable = list.filter((o) => !o.canceled_at && !o.shipped_at);
        const wantsCard = open.some((o) => o.wants_card);
        const free = orders.some((o) => o.free_ship && o.activity_id === c.activity_id && o.phone === c.phone);
        // 택배비·무료배송 실수를 처리 전에 알아채도록 금액을 나눠 보여준다
        const split = `${open.some((o) => bearers.has(o.id)) ? `상품값 ${won(total - SHIP_FEE)} + 택배비 ${won(SHIP_FEE)} = ${won(total)}\n무료배송이면 취소하고 '무료배송'을 체크해주세요.` : `상품값 ${won(total)} (${free ? "무료배송" : "묶음배송, 택배비 없음"})`}\n\n`;
        const cardOrder = wantsCard && total >= CARD_MIN; // 카드로 받을 주문: 입금 안내를 보내면 현금을 내라는 뜻으로 오해한다
        return (
          <div key={key} className="admin-card" style={{ padding: "1rem", marginBottom: "0.75rem" }}>
            <div>
              <b>{c.customer_name}</b> {c.depositor_name && <span>(입금자 {c.depositor_name})</span>} · {c.phone}{" "}
              {wantsCard && <span className="admin-badge admin-badge-purple">카드 희망</span>}
            </div>
            <div style={{ color: "#6b7280", fontSize: "0.85rem" }}>
              {[...new Set(list.map((o) => o.address))].join(" / ")}{" "}
              {editable.some((o) => !isFullAddress(o.address)) && <span className="admin-badge admin-badge-red">주소 확인 필요</span>}{" "}
              {editable.length > 0 && <button className="admin-btn admin-btn-ghost admin-btn-sm" disabled={busy} onClick={() => editAddress(editable)}>주소 수정</button>}<br />
              {kstDate(c.activity.scheduled_at)} {c.activity.crew_label} · {c.activity.title}
            </div>
            {list.some((o) => !o.canceled_at) && (
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6, marginTop: 6, fontSize: "0.85rem", fontWeight: free ? 700 : 400 }}>
                <input type="checkbox" checked={free} disabled={busy} onChange={async () => {
                  const prices = Object.fromEntries(open.map((o) => [o.id, priceText(o)]).filter(([, v]) => v)); // 결제 전 주문은 상품값을 그대로 두고 택배비만 더하거나 뺀다
                  await act(list, "free_ship", { free: !free }, (free
                  ? "무료배송 표시를 지울까요?\n크루 정산금에서 뺀 택배비 4,000원도 없어집니다.\n결제 전 주문에는 택배비 4,000원을 더하고, 이미 받은 금액에는 택배비가 들어 있는 것으로 계산합니다."
                  : "무료배송으로 표시할까요?\n고객에게 택배비를 받지 않고, 입금완료되면 크루 정산금에서 택배비 4,000원을 뺍니다.\n결제 전 주문은 상품값만 받고, 이미 받은 금액은 전부 판매가로 계산합니다.") + (open.some((o) => o.payment?.status === "pending") ? "\n\n이미 보낸 카드 링크는 막히니 다시 보내주세요." : ""));
                  setDrafts((prev) => ({ ...prev, ...prices }));
                }} />
                무료배송 (크루 부담)
              </label>
            )}
            {list.map((o) => (
              <div key={o.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem", borderTop: "1px solid #e5e7eb", padding: "0.6rem 0", marginTop: "0.6rem" }}>
                <span style={{ flex: "1 1 200px" }}><b>{o.product_name}</b> {o.option_text} × {o.quantity}</span>
                {o.canceled_at ? <><span>{won(o.amount ?? 0)}</span><span className="admin-badge admin-badge-gray">{isReturned(o) ? `반품 ${kstDate(o.canceled_at)}` : "취소"}</span></> : isPaid(o) ? (
                  <>
                    <span>{won(o.amount ?? 0)}</span>
                    <span className="admin-badge admin-badge-green">{o.payment?.status === "paid" || o.paid_method === "card" ? "카드 완료" : "입금완료"}</span>
                    {o.shipped_at ? (
                      <button className="admin-btn admin-btn-ghost admin-btn-sm" disabled={busy} onClick={() => act([o], "unship", {}, "발송완료를 취소할까요? 송장번호도 지워집니다.")}>발송완료 ✓ {CARRIER_CODES[o.carrier_code ?? ""]} {o.tracking_no}</button>
                    ) : o.paid_at && (
                      <button className="admin-btn admin-btn-ghost admin-btn-sm" disabled={busy} onClick={() => act([o], "undo_pay", {}, "입금완료를 취소할까요? 매출에서 빠집니다.")}>완료 취소</button>
                    )}
                    {o.shipped_at && <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={busy} onClick={() => act([o], "return", {}, `${o.product_name} ${won(o.amount ?? 0)} 주문을 반품 처리할까요?\n매출과 크루 정산금에서 빠지고 되돌릴 수 없습니다. 고객 환불은 직접 보내주세요.\n(카드 링크 결제는 개인결제 메뉴에서 먼저 환불)`)}>반품 처리</button>}
                  </>
                ) : (
                  <>
                    <input
                      className="admin-input" style={{ width: 130, textAlign: "right" }} inputMode="numeric" placeholder="상품값" aria-label={`${o.product_name} 상품값 (택배비 제외)`}
                      value={priceText(o)}
                      onChange={(e) => setDrafts({ ...drafts, [o.id]: parse(e.target.value)?.toLocaleString("ko-KR") ?? "" })}
                    />
                    <span style={{ fontSize: "0.8rem", color: "#6b7280" }}>{bearers.has(o.id) ? `+ 택배비 ${SHIP_FEE.toLocaleString()}` : free ? "무료배송 (택배비 없음)" : "묶음배송 (택배비 없음)"}</span>
                    {o.payment?.status === "pending" && <span className="admin-badge admin-badge-yellow">카드 링크 보냄</span>}
                    <button className="admin-btn admin-btn-ghost admin-btn-sm" disabled={busy} onClick={() => act([o], "cancel", {}, "이 주문을 취소할까요?")}>주문 취소</button>
                    <select className="admin-input" style={{ width: "auto", maxWidth: 170, fontSize: "0.8rem" }} aria-label={`${o.product_name} 다른 방송으로 옮기기`} disabled={busy} value=""
                      onChange={(e) => { const a = data.activities.find((x) => x.id === e.target.value); if (a) act([o], "move", { activityId: a.id }, `${c.customer_name} · ${o.product_name} 주문을\n${activityText(a)} 방송으로 옮길까요?\n매출과 정산이 옮긴 방송의 크루에게 잡힙니다.`); }}>
                      <option value="">다른 방송으로 옮기기</option>
                      {data.activities.filter((a) => a.id !== o.activity_id).map((a) => <option key={a.id} value={a.id}>{activityText(a)}</option>)}
                    </select>
                  </>
                )}
                {returnOf.has(o.id) && (
                  <div style={{ flex: "1 1 100%", padding: "0.6rem 0.75rem", borderRadius: 8, background: "#fef2f2", color: "#7f1d1d", fontSize: "0.9rem", overflowWrap: "anywhere" }}>
                    <b>↩️ 반품 신청 · {RETURN_REASONS[returnOf.get(o.id)!.reason]}</b> ({returnOf.get(o.id)!.crew}, {kstDate(returnOf.get(o.id)!.created_at)})
                    <div style={{ whiteSpace: "pre-wrap" }}>{returnOf.get(o.id)!.detail}</div>
                    <div style={{ marginTop: 4, fontSize: "0.8rem" }}>{o.shipped_at ? "‘반품 처리’를 누르면" : isPaid(o) ? "발송 전 주문입니다. ‘완료 취소’ 후 ‘주문 취소’를 누르면" : "‘주문 취소’를 누르면"} 신청도 처리완료로 바뀝니다. <button className="admin-btn admin-btn-ghost admin-btn-sm" disabled={busy} onClick={() => rejectReturn(o)}>신청 거절</button></div>
                  </div>
                )}
              </div>
            ))}
            {open.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0.5rem", borderTop: "1px solid #e5e7eb", paddingTop: "0.6rem" }}>
                <b style={{ marginRight: "auto" }}>받을 금액 {won(total)}</b>
                <button className={`admin-btn admin-btn-${cardOrder ? "ghost" : "primary"}`} disabled={busy || !ready} onClick={() => act(open, "pay", { method: "cash" }, `${split}${cardOrder ? "카드 결제를 원한 고객입니다.\n계좌로 " : ""}${won(total)} 입금을 확인하셨나요?\n고객(${c.phone})에게 입금 확인 문자가 갑니다.`)}>입금완료</button>
                <button className={`admin-btn admin-btn-${cardOrder ? "primary" : "secondary"}`} disabled={busy || !ready || total < CARD_MIN} title={total < CARD_MIN ? "10만원 이상부터 가능" : undefined} onClick={() => act(open, "send_card", {}, `${split}${c.phone}로 ${won(total)} 카드 결제 링크를 문자로 보낼까요?`)}>카드 링크 보내기</button>
                {!cardOrder && <button className="admin-btn admin-btn-secondary" disabled={busy || !ready} onClick={() => act(open, "send_cash", {}, `${split}${c.phone}로 ${won(total)} 입금 안내를 문자로 보낼까요?`)}>입금 안내 보내기</button>}
                <button className="admin-btn admin-btn-ghost" disabled={busy || !ready} onClick={() => act(open, "pay", { method: "card" }, `${split}다른 방법으로 받은 카드결제 ${won(total)}을 완료 처리할까요?`)}>카드 결제완료</button>
              </div>
            )}
            {toShip.length > 0 && (
              <div style={{ borderTop: "1px solid #e5e7eb", marginTop: "0.6rem" }}>
                <ShipForm busy={busy} onShip={(carrierCode, trackingNo) => act(toShip, "ship", { carrierCode, trackingNo }, `${c.phone}로 ${CARRIER_CODES[carrierCode]} ${trackingNo} 발송 문자를 보낼까요?`)} />
                <button className="admin-btn admin-btn-ghost admin-btn-sm" style={{ marginTop: 6 }} disabled={busy} onClick={() => act(toShip, "ship", {}, "송장 없이 발송완료로 바꿀까요? 고객에게 문자는 가지 않습니다.")}>송장 없이 발송완료 (직접 전달)</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
