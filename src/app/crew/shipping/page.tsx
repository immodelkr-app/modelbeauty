"use client";

// ============================================================
// /crew/shipping — 크루 배송 관리: 본인 방송의 입금완료 주문을 보고 송장번호 입력
// ============================================================

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import ShipForm from "@/components/live/ShipForm";
import { isFullAddress } from "@/lib/live-order-sheet";
import { CARRIER_CODES } from "@/lib/sweettracker";

interface Order {
  id: string;
  group: string;
  product_name: string;
  option_text: string | null;
  quantity: number;
  shipped_at: string | null;
  carrier_code: string | null;
  tracking_no: string | null;
  customer: { name: string; phone: string; address: string };
  broadcast: { title: string; scheduled_at: string };
}

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const phoneText = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, "$1-$2-$3");
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });

export default function CrewShippingPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  const [shipped, setShipped] = useState(false);
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch("/api/crew/shipping")).json();
      if (!d.success) return setError(d.error);
      setOrders(d.data);
      setError("");
    } catch {
      setError("인터넷 연결을 확인해주세요.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // 같은 고객 + 같은 발송 상태(송장)끼리 한 묶음
  const groups = new Map<string, Order[]>();
  for (const o of (orders ?? []).filter((x) => !!x.shipped_at === shipped)) {
    const key = `${o.group}|${o.tracking_no ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), o]);
  }

  async function ship(list: Order[], carrier: string, trackingNo: string) {
    if (!confirm(`${list[0].customer.name}님께 ${CARRIER_CODES[carrier]} ${trackingNo} 문자를 보내고 저장할까요?`)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crew/shipping", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: list.map((o) => o.id), carrierCode: carrier, trackingNo, edit: shipped }),
      });
      const d = await res.json();
      if (!d.success) alert(d.error);
      else {
        setEditing("");
        if (d.warning) alert(d.warning);
      }
      await load();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 저장됐는지 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 60vh" }}>
      <Link href="/crew" style={{ color: "#6b7280", fontSize: "0.9rem" }}>‹ 크루 홈</Link>
      <h1 style={{ margin: "0.25rem 0 1rem", fontSize: "1.4rem", color: "#111827" }}>📦 배송 관리</h1>
      {error ? <p role="alert" style={card}>{error}</p> : !orders ? <p>불러오는 중...</p> : (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "#e5e7eb", padding: 4, borderRadius: 12, marginBottom: "1rem" }}>
            {[false, true].map((v) => (
              <button key={String(v)} aria-pressed={shipped === v} onClick={() => { setShipped(v); setEditing(""); }}
                style={{ padding: "0.65rem", fontSize: "0.95rem", fontWeight: 700, border: 0, borderRadius: 9, cursor: "pointer", background: shipped === v ? "#fff" : "transparent", color: shipped === v ? "#111827" : "#4b5563" }}>
                {v ? "보낸 주문" : "보낼 주문"} ({orders.filter((o) => !!o.shipped_at === v).length})
              </button>
            ))}
          </div>
          {!groups.size && <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>{shipped ? "보낸 주문이 없습니다" : "보낼 주문이 없습니다. 입금이 확인되면 여기에 나옵니다."}</p>}
          {[...groups].map(([key, list]) => {
            const o = list[0];
            return (
              <article key={key} style={card}>
                <p style={{ margin: 0, fontSize: "0.8rem", color: "#6b7280", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{day(o.broadcast.scheduled_at)} 방송 · {o.broadcast.title}</p>
                <ul style={{ margin: "0.4rem 0 0.75rem", padding: 0, listStyle: "none" }}>
                  {list.map((x) => (
                    <li key={x.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, padding: "0.15rem 0", fontSize: "1.1rem", lineHeight: 1.4 }}>
                      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}><b>{x.product_name}</b> {x.option_text}</span>
                      <b style={{ flexShrink: 0 }}>{x.quantity}개</b>
                    </li>
                  ))}
                </ul>
                <div style={{ padding: "0.75rem 0.9rem", borderRadius: 12, background: "#f6f6f8", fontSize: "0.95rem", lineHeight: 1.5 }}>
                  <p style={{ margin: 0, display: "flex", justifyContent: "space-between", gap: 12 }}><b>{o.customer.name}</b><span style={{ flexShrink: 0 }}>{phoneText(o.customer.phone)}</span></p>
                  <p style={{ margin: "0.2rem 0 0", color: "#374151", userSelect: "all", wordBreak: "keep-all", overflowWrap: "anywhere" }}>{[...new Set(list.map((x) => x.customer.address))].join(" / ")}</p>
                  {!shipped && list.some((x) => !isFullAddress(x.customer.address)) && <p style={{ margin: "0.35rem 0 0", fontSize: "0.85rem", fontWeight: 700, color: "#b45309", wordBreak: "keep-all" }}>주소가 부족합니다. 보내기 전에 관리자에게 확인해주세요.</p>}
                </div>
                {shipped && (
                  <p style={{ margin: "0.75rem 0 0", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: "0.95rem", color: "#15803d", fontWeight: 700 }}>
                    <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{o.tracking_no ? `${CARRIER_CODES[o.carrier_code ?? ""] ?? ""} ${o.tracking_no}` : "송장 없이 발송"}<span style={{ display: "block", fontSize: "0.8rem", fontWeight: 500, color: "#6b7280" }}>{day(o.shipped_at!)} 발송</span></span>
                    <button onClick={() => setEditing(editing === key ? "" : key)} style={{ flexShrink: 0, border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#374151", fontSize: "0.9rem", padding: "0.5rem 0.9rem", cursor: "pointer" }}>{editing === key ? "닫기" : "수정"}</button>
                  </p>
                )}
                {(!shipped || editing === key) && (
                  <ShipForm carrierCode={o.carrier_code} trackingNo={o.tracking_no} busy={busy} onShip={(c, n) => ship(list, c, n)} />
                )}
              </article>
            );
          })}
          <p style={{ margin: "1rem 0 0", fontSize: "0.8rem", lineHeight: 1.6, color: "#6b7280", wordBreak: "keep-all" }}>고객 정보는 배송에만 사용해주세요. 발송 30일 뒤에는 가려집니다. 구글폼 주문은 나오지 않습니다.</p>
        </>
      )}
    </main>
  );
}
