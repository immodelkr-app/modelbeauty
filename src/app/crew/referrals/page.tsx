"use client";

// ============================================================
// /crew/referrals — 크루 추천 링크: 상품별 내 링크 복사, 추천 판매 내역
// ============================================================

import { useEffect, useState } from "react";
import Link from "next/link";

interface Item { id: string; name: string; slug: string; image: string | null; price: number; earn: number }
interface Sale { id: string; name: string; quantity: number; orderedAt: string; confirmed: boolean; earn: number }

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

export default function CrewReferralsPage() {
  const [data, setData] = useState<{ crewId: string; products: Item[]; sales: Sale[] } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    fetch("/api/crew/referrals")
      .then((r) => r.json())
      .then((d) => (d.success ? setData(d.data) : setError(d.error)))
      .catch(() => setError("인터넷 연결을 확인해주세요."));
  }, []);

  async function copy(p: Item) {
    // 대가를 받는 추천은 게시물에 표시해야 해서 문구를 링크와 함께 복사한다
    const text = `[광고] 구매 시 제가 판매 수수료를 받습니다.\n${p.name}\nhttps://www.modelbeauty.kr/products/${encodeURIComponent(p.slug)}?ref=${data!.crewId}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(p.id);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      prompt("아래 내용을 길게 눌러 복사하세요.", text);
    }
  }

  const products = data?.products.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 3rem" }}>
      <Link href="/crew" style={{ color: "#6b7280", fontSize: "0.9rem" }}>‹ 크루 홈</Link>
      <h1 style={{ margin: "0.25rem 0 1rem", fontSize: "1.4rem", color: "#111827" }}>🛍️ 상품 추천 링크</h1>
      {error ? <p role="alert" style={card}>{error}</p> : !data ? <p>불러오는 중...</p> : (
        <>
          <p style={{ ...card, margin: "0 0 0.75rem", fontSize: "0.85rem", color: "#4b5563", lineHeight: 1.6 }}>
            링크를 인스타나 톡에 올려주세요. 고객이 링크를 누르고 7일 안에 그 상품을 사면 수수료가 쌓이고, 구매확정된 주문이 월 정산에 들어갑니다. 크루가 직접 산 주문과 라이브 방송 주문은 제외됩니다. 복사되는 [광고] 문구는 지우지 말고 함께 올려주세요.
          </p>
          <input aria-label="상품 검색" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="상품 검색" style={{ width: "100%", padding: "0.7rem", fontSize: "1rem", border: "1px solid #d1d5db", borderRadius: 10, boxSizing: "border-box", marginBottom: "0.75rem" }} />
          {!products.length && <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>{query ? "검색된 상품이 없습니다" : "아직 추천할 수 있는 상품이 없습니다. 입점업체 상품이 등록되면 여기에 나옵니다."}</p>}
          {products.map((p) => (
            <article key={p.id} style={{ ...card, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.image && <img src={p.image} alt="" loading="lazy" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0, wordBreak: "keep-all", overflowWrap: "anywhere" }}>
                <b style={{ fontSize: "0.92rem" }}>{p.name}</b>
                <p style={{ margin: "0.2rem 0 0", fontSize: "0.85rem", color: "#4b5563" }}>{won(p.price)}</p>
                <p style={{ margin: 0, fontSize: "0.9rem", fontWeight: 700, color: "#db2777" }}>1개 판매 시 {won(p.earn)}</p>
              </div>
              <button onClick={() => copy(p)} aria-label={`${p.name} 추천 링크 복사`} style={{ width: "100%", padding: "0.7rem", border: 0, borderRadius: 10, background: "#7c3aed", color: "#fff", fontWeight: 700, cursor: "pointer" }}>{copied === p.id ? "복사됨 ✓" : "내 링크 복사"}</button>
            </article>
          ))}
          <h2 style={{ margin: "1.25rem 0 0.6rem", fontSize: "1.05rem", color: "#111827" }}>추천 판매 내역</h2>
          {!data.sales.length && <p style={{ ...card, textAlign: "center", color: "#6b7280" }}>아직 추천 판매가 없습니다</p>}
          {data.sales.map((s) => (
            <article key={s.id} style={{ ...card, display: "flex", justifyContent: "space-between", gap: 8, fontSize: "0.9rem" }}>
              <div>
                <b>{s.name}</b> {s.quantity}개
                <div style={{ fontSize: "0.8rem", color: "#6b7280" }}>{new Date(s.orderedAt).toLocaleDateString("ko-KR")}</div>
              </div>
              <div style={{ flexShrink: 0, textAlign: "right" }}>
                <b>{won(s.earn)}</b>
                <div style={{ fontSize: "0.8rem", color: s.confirmed ? "#15803d" : "#b45309" }}>{s.confirmed ? "구매확정" : "확정 대기"}</div>
              </div>
            </article>
          ))}
          <p style={{ fontSize: "0.8rem", color: "#6b7280" }}>금액은 세전이며, 고객이 할인을 받으면 실제 결제한 상품 금액 기준으로 계산됩니다. 무료배송 주문은 택배비 4,000원 중 2,000원을 뺀 금액입니다. 최근 100건까지 보입니다.</p>
        </>
      )}
    </main>
  );
}
