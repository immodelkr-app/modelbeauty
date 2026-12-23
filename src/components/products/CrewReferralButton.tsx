"use client";

// 상품 상세의 크루 전용 칸(크루가, 추천 링크 버튼) — 크루로 연결된 계정에만 보인다

import { useEffect, useState } from "react";
import { referralText } from "@/lib/crew-referral";
import { useAuthStore } from "@/store/auth.store";

type Referral = { crewId: string; products: { price: number; crewPrice: number; earn: number }[] };

export default function CrewReferralButton({ productId, name, slug }: { productId: string; name: string; slug: string }) {
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const [ref, setRef] = useState<Referral | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isLoggedIn) return;
    fetch("/api/crew/me")
      .then((r) => r.json())
      .then((me) => (me.data ? fetch(`/api/crew/referrals?productId=${productId}`).then((r) => r.json()) : null))
      .then((r) => { if (r?.success) setRef(r.data); })
      .catch(() => {});
  }, [isLoggedIn, productId]);

  if (!isLoggedIn || !ref) return null;
  const product = ref.products[0];
  const earn = product?.earn;

  async function copy() {
    const text = referralText({ name, slug }, ref!.crewId);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      prompt("아래 내용을 길게 눌러 복사하세요.", text);
    }
  }

  return (
    <section aria-label="크루 전용 혜택" style={{ padding: "1rem", background: "#f5f3ff", border: "1px solid #ddd6fe", borderRadius: 16, color: "#111827" }}>
      <p style={{ margin: 0, fontSize: "0.8125rem", fontWeight: 700, color: "#6d28d9" }}>🎬 크루에게만 보여요</p>
      {product && product.crewPrice < product.price && (
        <p style={{ margin: "0.25rem 0 0.75rem", paddingBottom: "0.75rem", borderBottom: "1px solid #ddd6fe", fontSize: "0.95rem", wordBreak: "keep-all" }}>
          내가 사면 크루가 <b style={{ color: "#db2777" }}>{product.crewPrice.toLocaleString("ko-KR")}원</b>
          <span style={{ display: "block", marginTop: 2, fontSize: "0.78rem", color: "#6b7280" }}>결제할 때 10% 자동 할인 · 쿠폰, 등급 할인과 중복 불가</span>
        </p>
      )}
      {earn ? (
        <>
          <p style={{ margin: "0.25rem 0 0.75rem", fontSize: "0.95rem", wordBreak: "keep-all" }}>
            내 링크로 1개 판매되면 <b style={{ color: "#db2777" }}>{earn.toLocaleString("ko-KR")}원</b> <span style={{ fontSize: "0.8rem", color: "#6b7280" }}>(세전)</span>
          </p>
          <button onClick={copy} style={{ width: "100%", padding: "0.75rem", border: 0, borderRadius: 10, background: "#7c3aed", color: "#fff", fontWeight: 700, fontSize: "0.95rem", fontFamily: "inherit", cursor: "pointer" }}>{copied ? "복사됨 ✓" : "내 추천 링크 복사"}</button>
          <p style={{ margin: "0.5rem 0 0", fontSize: "0.78rem", color: "#6b7280", wordBreak: "keep-all" }}>아래 &lsquo;공유하기&rsquo;로 보내면 수수료가 쌓이지 않습니다.</p>
        </>
      ) : (
        <p style={{ margin: "0.25rem 0 0", fontSize: "0.88rem", color: "#4b5563", wordBreak: "keep-all" }}>이 상품은 크루 할인·추천 수수료 대상이 아닙니다.</p>
      )}
    </section>
  );
}
