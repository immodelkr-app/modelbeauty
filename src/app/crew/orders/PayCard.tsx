"use client";

import { useState } from "react";

/** 입금 전 주문 (한 고객 묶음은 group이 같다). ship = 이 주문에 붙는 택배비, price = 택배비를 뺀 상품값 */
export type OpenOrder = { id: string; group: string; name: string; customer: string; ship: number; free: boolean; canFree: boolean; price: number | null; wantsCard: boolean; linkSent: boolean };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const btn: React.CSSProperties = { flex: 1, padding: "0.75rem 0.5rem", border: 0, borderRadius: 12, fontWeight: 700, fontSize: "0.95rem", cursor: "pointer" };

/** 고객 한 명에게 받을 금액을 정해 카드 링크·입금 안내 문자를 보낸다 */
export default function PayCard({ orders, cardMin, reload }: { orders: OpenOrder[]; cardMin: number; reload: () => Promise<void> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const priceOf = (o: OpenOrder) => (o.id in drafts ? Number(drafts[o.id]) || null : o.price);
  const { free, canFree, customer } = orders[0];
  const goods = orders.reduce((t, o) => t + (priceOf(o) ?? 0), 0);
  const ship = orders.reduce((t, o) => t + o.ship, 0);
  const total = goods + ship;
  const ready = orders.every(priceOf);
  const cardOrder = orders.some((o) => o.wantsCard) && total >= cardMin; // 카드 희망 고객에게 입금 안내를 보내면 현금을 내라는 뜻으로 오해한다
  const linkSent = orders.some((o) => o.linkSent);

  async function send(body: object, question: string, done: string) {
    if (!confirm(question)) return;
    setBusy(true);
    try {
      const d = await (await fetch("/api/crew/orders", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: orders.map((o) => o.id), ...body }) })).json();
      if (!d.success) alert(d.error);
      else if (done) { alert(done); setDrafts({}); }
      await reload();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 처리됐는지 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }
  const request = (action: "send_card" | "send_cash") => send(
    { action, total, prices: Object.fromEntries(orders.map((o) => [o.id, priceOf(o)])) },
    `${customer} 고객님께 ${action === "send_card" ? "카드 결제 링크를" : "입금 안내를"} 문자로 보낼까요?\n\n${ship ? `상품값 ${won(goods)} + 택배비 ${won(ship)} = ${won(total)}` : `${won(total)} (${free ? "무료배송" : "묶음배송, 택배비 없음"})`}`,
    "보냈습니다.",
  );

  return (
    <div style={{ padding: "0.75rem 0", borderTop: "1px solid #f3f4f6" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <b>{customer} 고객님</b>
        <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "#7c3aed" }}>{[orders.some((o) => o.wantsCard) && "카드 희망", linkSent && "카드 링크 보냄"].filter(Boolean).join(" · ")}</span>
      </div>
      {orders.map((o) => (
        <label key={o.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
          <span style={{ overflowWrap: "anywhere" }}>{o.name}</span>
          <input
            value={o.id in drafts ? drafts[o.id] && Number(drafts[o.id]).toLocaleString("ko-KR") : o.price?.toLocaleString("ko-KR") ?? ""}
            onChange={(e) => setDrafts({ ...drafts, [o.id]: e.target.value.replace(/\D/g, "").slice(0, 9) })}
            inputMode="numeric" placeholder="상품값" aria-label={`${o.name} 상품값 (택배비 제외)`} disabled={busy}
            style={{ width: 130, flexShrink: 0, padding: "0.6rem", fontSize: "1rem", textAlign: "right", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#111827" }}
          />
        </label>
      ))}
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, minHeight: 32, fontSize: "0.92rem", fontWeight: free ? 700 : 400 }}>
        <input
          type="checkbox" checked={free} disabled={busy || !canFree} style={{ width: 20, height: 20 }}
          onChange={() => send({ action: "free_ship", free: !free }, `${free ? "무료배송을 취소할까요?\n고객에게 택배비 4,000원을 받습니다." : "무료배송으로 할까요?\n고객은 상품값만 내고, 입금되면 크루 정산금에서 택배비 4,000원을 뺍니다."}${linkSent ? "\n\n이미 보낸 카드 링크는 막히니 다시 보내주세요." : ""}`, "")}
        />
        무료배송 (크루 정산에서 4,000원 차감)
      </label>
      <p style={{ margin: "0.5rem 0", textAlign: "right" }}>
        <span style={{ fontSize: "0.82rem", color: "#6b7280" }}>{ship ? `택배비 ${won(ship)} 포함` : free ? "무료배송" : "묶음배송 (택배비 없음)"} </span>
        <b>받을 금액 {ready ? won(total) : "-"}</b>
      </p>
      <div style={{ display: "flex", gap: 8 }}>
        <button disabled={busy || !ready || total < cardMin} onClick={() => request("send_card")} style={{ ...btn, background: "#7c3aed", color: "#fff", opacity: busy || !ready || total < cardMin ? 0.4 : 1 }}>카드 링크 보내기</button>
        {!cardOrder && <button disabled={busy || !ready} onClick={() => request("send_cash")} style={{ ...btn, background: "#f3f4f6", color: "#111827", opacity: busy || !ready ? 0.4 : 1 }}>입금 안내 보내기</button>}
      </div>
      {ready && total < cardMin && <p style={{ margin: "0.4rem 0 0", fontSize: "0.8rem", color: "#6b7280" }}>카드 결제는 {won(cardMin)} 이상부터 됩니다.</p>}
    </div>
  );
}
