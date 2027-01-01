"use client";

// ============================================================
// /crew/orders — 내 방송 주문내역 (방송 중 확인용, 20초마다 자동 갱신)
// ============================================================

import { useCallback, useEffect, useState } from "react";
import PayCard, { type OpenOrder } from "./PayCard";

interface Order { submitted_at: string | null; product_name: string | null; option_text: string | null; quantity: number | null; paid: boolean; shipped: boolean; customer: string | null }
interface Settle { crewSales: number | null; fee: { amount: number; tax: number } | null; hasSales: boolean; entries: { id: string; entry_date: string; amount: number; reason: string }[] }
interface Canceled { id: string; name: string; customer: string; returned: boolean; at: string }
interface Broadcast { id: string; title: string; crew_label: string; scheduled_at: string; orders: Order[]; open: OpenOrder[]; settle: Settle | null; canceled: Canceled[] }

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const state = (o: Order) => (o.shipped ? ["발송완료", "#15803d"] : o.paid ? ["입금완료", "#1d4ed8"] : ["입금 대기", "#b45309"]);

/** 방송 1건의 내 정산: 정산금 - 세금 ± 환불·차감. 월 합계는 크루 홈 */
function SettleCard({ s, unpaid }: { s: Settle; unpaid: number }) {
  const net = (s.fee ? s.fee.amount - s.fee.tax : 0) + s.entries.reduce((t, e) => t + e.amount, 0);
  const waiting = s.hasSales && !s.fee;
  const rows = [
    ...(s.crewSales ? [{ key: "sales", label: "크루판매 매출", n: s.crewSales }] : []),
    ...(s.fee?.amount ? [{ key: "fee", label: "내 정산금 (세전)", n: s.fee.amount }, { key: "tax", label: "세금 3.3%", n: -s.fee.tax }] : []),
    ...s.entries.map((e) => ({ key: e.id + e.entry_date, label: e.reason, n: e.amount })),
  ];
  return (
    <section aria-label="이 방송 정산" style={card}>
      <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>💰 이 방송 정산</h2>
      {rows.map((r) => (
        <div key={r.key} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "0.4rem 0", borderTop: "1px solid #f3f4f6", fontSize: "0.9rem" }}>
          <span style={{ overflowWrap: "anywhere" }}>{r.label}</span>
          <b style={{ flexShrink: 0, color: r.n < 0 ? "#dc2626" : undefined }}>{won(r.n)}</b>
        </div>
      ))}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, paddingTop: "0.6rem", borderTop: "1px solid #e5e7eb", fontWeight: 800 }}>
        <span>이 방송에서 내 몫</span>
        <span style={{ color: waiting ? "#b45309" : net < 0 ? "#dc2626" : "#be185d" }}>{waiting ? "정산금 확인 중" : won(net)}</span>
      </div>
      <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "#6b7280" }}>
        {!s.hasSales && "정산에 들어간 판매가 없습니다. "}{unpaid > 0 && `입금 대기 ${unpaid}건은 입금이 확인되면 들어갑니다. `}반품이 생기면 금액이 바뀔 수 있습니다. 한 달 합계와 지급일은 크루 홈에서 확인하세요.
      </p>
    </section>
  );
}

export default function CrewOrdersPage() {
  const [list, setList] = useState<Broadcast[] | null>(null);
  const [picked, setPicked] = useState("");
  const [error, setError] = useState("");
  const [cardMin, setCardMin] = useState(0);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch("/api/crew/orders")).json();
      if (!d.success) return setError(d.error);
      setList(d.data);
      setCardMin(d.cardMin);
      setError("");
    } catch {
      setError("인터넷 연결을 확인해주세요.");
    }
  }, []);
  useEffect(() => {
    load();
    const refresh = () => { if (!document.hidden) load(); };
    const t = setInterval(refresh, 20_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);

  // 기본은 가장 최근 방송 (오늘 방송이 있으면 오늘 방송)
  const b = list?.find((x) => x.id === picked) ?? list?.[0];
  const items = new Map<string, { name: string; qty: number }>();
  for (const o of b?.orders ?? []) {
    const name = [o.product_name ?? "상품명 없음", o.option_text].filter(Boolean).join(" · ");
    const key = name.toLowerCase().replace(/\s+/g, "");
    items.set(key, { name: items.get(key)?.name ?? name, qty: (items.get(key)?.qty ?? 0) + (o.quantity ?? 1) });
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 2rem" }}>
      <h1 style={{ margin: "0 0 1rem", fontSize: "1.4rem", color: "#111827" }}>📝 주문내역</h1>
      {error && <p role="alert" style={{ ...card, color: "#dc2626" }}>{error}</p>}
      {!list ? !error && <p>불러오는 중...</p> : !b ? (
        <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>최근 4개월 안에 확정된 방송이 없습니다</p>
      ) : (
        <>
          <select aria-label="방송 선택" value={b.id} onChange={(e) => setPicked(e.target.value)}
            style={{ width: "100%", padding: "0.75rem", fontSize: "1rem", border: "1px solid #d1d5db", borderRadius: 12, background: "#fff", color: "#111827", marginBottom: "0.75rem" }}>
            {list.map((x) => <option key={x.id} value={x.id}>{day(x.scheduled_at)} · {x.title}</option>)}
          </select>
          <section aria-label="주문 합계" style={{ ...card, display: "flex", textAlign: "center" }}>
            {[["주문", b.orders.length], ["입금 대기", b.orders.filter((o) => !o.paid).length], ["보낼 주문", b.orders.filter((o) => o.paid && !o.shipped).length]].map(([label, n]) => (
              <div key={label} style={{ flex: 1 }}>
                <div style={{ fontSize: "0.82rem", color: "#6b7280" }}>{label}</div>
                <div style={{ fontSize: "1.5rem", fontWeight: 800 }}>{n}<span style={{ fontSize: "0.9rem", fontWeight: 500 }}>건</span></div>
              </div>
            ))}
          </section>
          {b.settle && <SettleCard s={b.settle} unpaid={b.orders.filter((o) => !o.paid).length} />}
          {!b.orders.length ? <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>아직 주문이 없습니다</p> : (
            <>
              {b.open.length > 0 && (
                <section style={card}>
                  <h2 style={{ margin: "0 0 0.25rem", fontSize: "1.05rem" }}>💳 결제 안내 보내기</h2>
                  <p style={{ margin: "0 0 0.6rem", fontSize: "0.82rem", color: "#6b7280" }}>상품값만 넣으세요. 택배비 4,000원은 자동으로 더해집니다.</p>
                  {[...new Set(b.open.map((o) => o.group))].map((g) => <PayCard key={g} orders={b.open.filter((o) => o.group === g)} cardMin={cardMin} reload={load} />)}
                </section>
              )}
              <section style={card}>
                <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>상품별 수량</h2>
                {[...items.values()].sort((x, y) => y.qty - x.qty).map((i) => (
                  <div key={i.name} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0.35rem 0", borderTop: "1px solid #f3f4f6" }}><span>{i.name}</span><b style={{ flexShrink: 0 }}>{i.qty}개</b></div>
                ))}
              </section>
              <section style={card}>
                <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>들어온 주문 (최신순)</h2>
                {b.orders.map((o, i) => {
                  const [label, color] = state(o);
                  return (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0.5rem 0", borderTop: "1px solid #f3f4f6" }}>
                      <span><b>{o.product_name ?? "상품명 없음"}</b> {o.option_text} × {o.quantity ?? "?"}<span style={{ display: "block", fontSize: "0.8rem", color: "#6b7280" }}>{[o.customer, o.submitted_at && time(o.submitted_at)].filter(Boolean).join(" · ")}</span></span>
                      <span style={{ flexShrink: 0, fontSize: "0.85rem", fontWeight: 700, color }}>{label}</span>
                    </div>
                  );
                })}
              </section>
            </>
          )}
          {b.canceled.length > 0 && (
            <section style={card}>
              <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>↩️ 반품·취소된 주문 {b.canceled.length}건</h2>
              {b.canceled.map((o) => (
                <div key={o.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0.5rem 0", borderTop: "1px solid #f3f4f6" }}>
                  <span>{o.name}<span style={{ display: "block", fontSize: "0.8rem", color: "#6b7280" }}>{o.customer} · {day(o.at)} 처리</span></span>
                  <span style={{ flexShrink: 0, fontSize: "0.85rem", fontWeight: 700, color: "#dc2626" }}>{o.returned ? "반품" : "취소"}</span>
                </div>
              ))}
              <p style={{ margin: "0.3rem 0 0", fontSize: "0.78rem", color: "#6b7280" }}>위 주문 건수와 정산금에는 들어 있지 않습니다.</p>
            </section>
          )}
          <p style={{ fontSize: "0.8rem", color: "#6b7280" }}>20초마다 자동으로 새로고침됩니다. 상품은 고객이 적은 이름 그대로 집계합니다. 고객 이름은 성만 보이고, 구글폼 주문에는 나오지 않습니다.</p>
        </>
      )}
    </main>
  );
}
