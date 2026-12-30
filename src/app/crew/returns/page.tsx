"use client";

// ============================================================
// /crew/returns — 크루 반품·환불 신청: 본인 방송 주문을 골라 신청하고 처리 상태를 확인
// ============================================================

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RETURN_REASONS } from "@/lib/live-order-sheet";

interface Item { id: string; product_name: string; option_text: string | null; quantity: number; customer: string; broadcast: { title: string; scheduled_at: string } }
interface Order extends Item { activity_id: string; shipped: boolean }
interface Request extends Item { reason: keyof typeof RETURN_REASONS; detail: string; created_at: string; reject_reason: string | null; state: "requested" | "done" | "rejected" }

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const field: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "0.75rem", fontSize: "1rem", fontWeight: 400, border: "1px solid #d1d5db", borderRadius: 12, background: "#fff", color: "#111827" };
const label: React.CSSProperties = { display: "block", marginBottom: "0.75rem", fontSize: "0.9rem", fontWeight: 700 };
const STATE = { requested: ["접수", "#b45309"], done: ["처리완료", "#15803d"], rejected: ["거절", "#dc2626"] } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
const itemText = (o: Item) => `${[o.product_name, o.option_text].filter(Boolean).join(" ")} × ${o.quantity}`;
const EMPTY = { activityId: "", orderId: "", reason: "", detail: "" };

export default function CrewReturnsPage() {
  const [data, setData] = useState<{ requests: Request[]; orders: Order[] } | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await (await fetch("/api/crew/returns")).json();
      if (!d.success) return setError(d.error);
      setData(d.data);
      setError("");
    } catch {
      setError("인터넷 연결을 확인해주세요.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function send(method: "POST" | "DELETE", body: object) {
    setBusy(true);
    try {
      const d = await (await fetch("/api/crew/returns", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!d.success) alert(d.error);
      else if (method === "POST") {
        setForm(EMPTY);
        alert("신청했습니다. 관리자가 확인하고 처리합니다.");
      }
      await load();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 신청됐는지 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }

  const broadcasts = new Map((data?.orders ?? []).map((o) => [o.activity_id, o.broadcast]));

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 60vh" }}>
      <Link href="/crew" style={{ color: "#6b7280", fontSize: "0.9rem" }}>‹ 크루 홈</Link>
      <h1 style={{ margin: "0.25rem 0 1rem", fontSize: "1.4rem", color: "#111827" }}>↩️ 반품·환불 신청</h1>
      {error && <p role="alert" style={{ ...card, color: "#dc2626" }}>{error}</p>}
      {!data ? !error && <p>불러오는 중...</p> : (
        <>
          <form style={card} onSubmit={(e) => { e.preventDefault(); if (confirm("이 주문의 반품·환불을 신청할까요?")) send("POST", { orderId: form.orderId, reason: form.reason, detail: form.detail }); }}>
            {!data.orders.length ? <p style={{ margin: 0, textAlign: "center", color: "#6b7280" }}>신청할 수 있는 입금완료 주문이 없습니다</p> : (
              <>
                <label style={label}>방송
                  <select required style={field} value={form.activityId} onChange={(e) => setForm({ ...form, activityId: e.target.value, orderId: "" })}>
                    <option value="">선택해주세요</option>
                    {[...broadcasts].sort(([, a], [, b]) => b.scheduled_at.localeCompare(a.scheduled_at)).map(([id, b]) => <option key={id} value={id}>{day(b.scheduled_at)} · {b.title}</option>)}
                  </select>
                </label>
                <label style={label}>주문
                  <select required disabled={!form.activityId} style={field} value={form.orderId} onChange={(e) => setForm({ ...form, orderId: e.target.value })}>
                    <option value="">{form.activityId ? "선택해주세요" : "방송을 먼저 선택해주세요"}</option>
                    {data.orders.filter((o) => o.activity_id === form.activityId).map((o) => <option key={o.id} value={o.id}>{o.customer} · {itemText(o)} · {o.shipped ? "발송함" : "발송 전"}</option>)}
                  </select>
                </label>
                <label style={label}>사유
                  <select required style={field} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
                    <option value="">선택해주세요</option>
                    {Object.entries(RETURN_REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label style={label}>내용
                  <textarea required rows={3} maxLength={500} style={field} value={form.detail} onChange={(e) => setForm({ ...form, detail: e.target.value })} placeholder="예: 소매에 얼룩이 있어 반품을 원하세요" />
                </label>
                <button disabled={busy} style={{ width: "100%", padding: "0.85rem", border: 0, borderRadius: 12, background: "var(--mb-gradient)", color: "#fff", fontSize: "1rem", fontWeight: 700, cursor: "pointer", opacity: busy ? 0.6 : 1 }}>신청하기</button>
              </>
            )}
            <p style={{ margin: "0.75rem 0 0", fontSize: "0.8rem", lineHeight: 1.6, color: "#6b7280", wordBreak: "keep-all" }}>환불과 상품 회수는 관리자가 진행합니다. 고객 계좌번호는 적지 마세요. 구글폼 주문은 관리자에게 직접 알려주세요.</p>
          </form>
          <h2 style={{ margin: "1.25rem 0 0.5rem", fontSize: "1.05rem", color: "#111827" }}>신청 내역</h2>
          {!data.requests.length && <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>신청 내역이 없습니다</p>}
          {data.requests.map((r) => {
            const [text, color] = STATE[r.state];
            return (
              <article key={r.id} style={card}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><b style={{ minWidth: 0, overflowWrap: "anywhere" }}>{itemText(r)}</b><b style={{ flexShrink: 0, color }}>{text}</b></div>
                <p style={{ margin: "0.2rem 0", fontSize: "0.85rem", color: "#6b7280" }}>{r.customer} · {day(r.broadcast.scheduled_at)} 방송 · {day(r.created_at)} 신청</p>
                <p style={{ margin: 0, fontSize: "0.95rem", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>[{RETURN_REASONS[r.reason]}] {r.detail}</p>
                {r.state === "rejected" && <p style={{ margin: "0.4rem 0 0", fontSize: "0.95rem", color: "#dc2626", overflowWrap: "anywhere" }}>거절 이유: {r.reject_reason}</p>}
                {r.state === "requested" && <button disabled={busy} onClick={() => { if (confirm("이 신청을 취소할까요?")) send("DELETE", { id: r.id }); }} style={{ marginTop: "0.6rem", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#374151", fontSize: "0.9rem", padding: "0.5rem 0.9rem", cursor: "pointer" }}>신청 취소</button>}
              </article>
            );
          })}
        </>
      )}
    </main>
  );
}
