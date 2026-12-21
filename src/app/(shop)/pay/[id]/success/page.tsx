"use client";

// ============================================================
// /pay/[id]/success — 토스 결제 성공 리다이렉트 → 서버 승인
// ============================================================

import { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";

function SuccessContent() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const [state, setState] = useState<{ ok?: boolean; msg?: string; title?: string; amount?: number; points?: number }>({});
  const called = useRef(false);
  const back = sp.get("back");
  const backUrl = back?.startsWith("/live/") ? back : null; // 경매 결제 → 방송 화면으로 (다른 주소는 무시)

  useEffect(() => {
    if (called.current) return;
    called.current = true;
    fetch(`/api/pay/${id}/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentKey: sp.get("paymentKey"),
        orderId: sp.get("orderId"),
        amount: Number(sp.get("amount")),
      }),
    })
      .then((r) => r.json())
      .then((d) => setState(d.success ? { ok: true, title: d.title, amount: d.amount, points: d.points } : { ok: false, msg: d.error }))
      .catch(() => setState({ ok: false, msg: "결제 확인 중 오류가 발생했습니다." }));
  }, [id, sp]);

  return (
    <div style={{ maxWidth: 480, margin: "3rem auto", padding: "2rem 1.5rem", textAlign: "center", background: "#fff", borderRadius: 16 }}>
      {state.ok === undefined && <p>결제를 확인하고 있어요...</p>}
      {state.ok === true && (
        <>
          <div style={{ fontSize: "3rem" }}>✅</div>
          <h1 style={{ fontSize: "1.3rem" }}>결제가 완료되었습니다</h1>
          <p style={{ margin: "0.5rem 0" }}>{state.title}</p>
          <p style={{ fontSize: "1.4rem", fontWeight: 800 }}>{state.amount?.toLocaleString()}원</p>
          {!!state.points && <p style={{ color: "#666" }}>이 중 {state.points.toLocaleString()}P 사용</p>}
          {backUrl && <a href={backUrl} style={{ color: "#7c3aed", fontWeight: 700 }}>방송으로 돌아가기</a>}
        </>
      )}
      {state.ok === false && (
        <>
          <h1 style={{ fontSize: "1.2rem" }}>결제를 완료하지 못했습니다</h1>
          <p style={{ color: "#dc2626" }}>{state.msg}</p>
          <a href={`/pay/${id}`} style={{ color: "#7c3aed", fontWeight: 700 }}>다시 시도하기</a>
        </>
      )}
    </div>
  );
}

export default function PersonalPaySuccessPage() {
  return (
    <Suspense fallback={<p style={{ textAlign: "center", marginTop: "3rem" }}>결제를 확인하고 있어요...</p>}>
      <SuccessContent />
    </Suspense>
  );
}
