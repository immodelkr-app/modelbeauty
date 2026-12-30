"use client";

// ============================================================
// /crew/payments — 크루 개인결제: 링크 만들기·복사, 본인이 만든 링크의 결제 여부
// ============================================================

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

interface Payment {
  id: string;
  title: string;
  amount: number;
  status: "pending" | "paid" | "canceled";
  created_at: string;
  paid_at: string | null;
  refunded_at: string | null;
  customer: { name: string; phone: string; memo: string } | null;
}

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const input: React.CSSProperties = { width: "100%", padding: "0.7rem", fontSize: "1rem", border: "1px solid #d1d5db", borderRadius: 10, boxSizing: "border-box", marginTop: 4 };
const STATUS = { pending: ["결제 대기", "#b45309"], paid: ["결제완료", "#15803d"], canceled: ["취소", "#6b7280"] } as const;
const fmt = (s: string) => new Date(s).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export default function CrewPaymentsPage() {
  const [items, setItems] = useState<Payment[] | null>(null);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await (await fetch("/api/crew/payments")).json();
      if (!d.success) return setError(d.error);
      setItems(d.data);
      setError("");
    } catch {
      setError("인터넷 연결을 확인해주세요.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/crew/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, amount: Number(amount) }) });
      const d = await res.json();
      if (!d.success) return alert(d.error);
      setTitle("");
      setAmount("");
      await load();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 링크가 만들어졌는지 확인해주세요.");
    } finally {
      setSaving(false);
    }
  }

  async function copy(id: string) {
    const url = `https://www.modelbeauty.kr/pay/${id}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(id);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      prompt("아래 주소를 길게 눌러 복사하세요.", url);
    }
  }

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 3rem" }}>
      <Link href="/crew" style={{ color: "#6b7280", fontSize: "0.9rem" }}>‹ 크루 홈</Link>
      <h1 style={{ margin: "0.25rem 0 1rem", fontSize: "1.4rem", color: "#111827" }}>💳 개인결제</h1>
      {error ? <p role="alert" style={card}>{error}</p> : !items ? <p>불러오는 중...</p> : (
        <>
          <p style={{ ...card, background: "#fffbeb", color: "#92400e", fontSize: "0.9rem" }}>라이브 방송 주문은 여기서 만들지 마세요. 매출과 정산에서 빠집니다. <Link href="/crew/orders" style={{ fontWeight: 700, textDecoration: "underline" }}>주문내역</Link>에서 카드 링크를 보내주세요.</p>
          <form onSubmit={create} style={card}>
            <label style={{ display: "block", fontWeight: 600, fontSize: "0.9rem" }}>
              상품명
              <input style={input} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={100} placeholder="예: 12번 니트 블랙 L" />
            </label>
            <label style={{ display: "block", fontWeight: 600, fontSize: "0.9rem", marginTop: "0.75rem" }}>
              금액 (원)
              <input style={input} value={amount && Number(amount).toLocaleString("ko-KR")} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 9))} required inputMode="numeric" placeholder="예: 120,000" />
            </label>
            <button type="submit" disabled={saving} style={{ width: "100%", marginTop: "0.9rem", padding: "0.85rem", border: 0, borderRadius: 12, background: "var(--mb-gradient)", color: "#fff", fontWeight: 700, fontSize: "1rem", cursor: "pointer", opacity: saving ? 0.6 : 1 }}>{saving ? "만드는 중..." : "결제 링크 만들기"}</button>
          </form>
          {!items.length && <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>아직 만든 링크가 없습니다</p>}
          {items.map((p) => (
            <article key={p.id} style={card}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <b>{p.title}</b>
                <span style={{ flexShrink: 0, fontSize: "0.85rem", fontWeight: 700, color: p.refunded_at ? "#6b7280" : STATUS[p.status][1] }}>{p.refunded_at ? "환불" : STATUS[p.status][0]}</span>
              </div>
              <p style={{ margin: "0.25rem 0 0" }}>{p.amount.toLocaleString("ko-KR")}원 <span style={{ fontSize: "0.8rem", color: "#6b7280" }}>{p.paid_at ? `결제 ${fmt(p.paid_at)}` : `생성 ${fmt(p.created_at)}`}</span></p>
              {p.customer && <p style={{ margin: "0.4rem 0 0", fontSize: "0.9rem" }}>{p.customer.name} · {p.customer.phone}{p.customer.memo && <span style={{ display: "block", color: "#4b5563" }}>{p.customer.memo}</span>}</p>}
              {p.status === "pending" && <button onClick={() => copy(p.id)} style={{ marginTop: "0.6rem", padding: "0.55rem 1rem", border: 0, borderRadius: 10, background: "#f3f4f6", color: "#111827", fontWeight: 700, cursor: "pointer" }}>{copied === p.id ? "복사됨 ✓" : "링크 복사"}</button>}
            </article>
          ))}
          <p style={{ fontSize: "0.8rem", color: "#6b7280" }}>링크를 복사해 고객에게 보내주세요. 취소·환불은 관리자에게 요청해주세요. 개인결제 금액은 크루 매출에 자동으로 합산되지 않습니다.</p>
        </>
      )}
    </main>
  );
}
