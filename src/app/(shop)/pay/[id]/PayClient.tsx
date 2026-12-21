"use client";

import { useState } from "react";
import Link from "next/link";
import { MIN_POINTS, maxPoints, pointError } from "@/lib/personal-pay";

const box: React.CSSProperties = {
  maxWidth: 480,
  margin: "2rem auto",
  padding: "1.5rem",
  background: "#fff",
  borderRadius: 16,
  boxShadow: "0 6px 24px rgba(0,0,0,0.06)",
};
const input: React.CSSProperties = {
  width: "100%",
  padding: "0.85rem 1rem",
  fontSize: "1rem",
  border: "1px solid #ddd",
  borderRadius: 10,
  boxSizing: "border-box",
};
const label: React.CSSProperties = { display: "block", fontWeight: 600, margin: "1rem 0 0.4rem" };

export default function PayClient({
  id,
  title,
  amount,
  status,
  failMessage,
  pointRatio,
  balance,
  backUrl,
}: {
  id: string;
  title: string;
  amount: number;
  status: string;
  failMessage: string | null;
  pointRatio: number;
  balance: number | null;
  /** 경매 낙찰 결제면 방송 화면 주소 */
  backUrl: string | null;
}) {
  const [form, setForm] = useState({ name: "", phone: "", address: "", deliveryMemo: "" });
  const [error, setError] = useState(failMessage ? `결제가 완료되지 않았습니다: ${failMessage}` : "");
  const [busy, setBusy] = useState(false);
  const [pointsInput, setPointsInput] = useState("");
  const [paidByPoints, setPaidByPoints] = useState(false);
  const points = Number(pointsInput.replace(/\D/g, ""));
  const max = maxPoints(amount, pointRatio, balance ?? 0);
  const cardAmount = Math.max(0, amount - points);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value });

  if (paidByPoints) {
    return (
      <div style={{ ...box, textAlign: "center" }}>
        <div style={{ fontSize: "3rem" }}>✅</div>
        <h1 style={{ fontSize: "1.3rem" }}>결제가 완료되었습니다</h1>
        <p style={{ margin: "0.5rem 0" }}>{title}</p>
        <p style={{ fontSize: "1.4rem", fontWeight: 800 }}>{amount.toLocaleString()}P 사용</p>
        {backUrl && <Link href={backUrl} style={{ color: "#7c3aed", fontWeight: 700 }}>방송으로 돌아가기</Link>}
      </div>
    );
  }

  if (status !== "pending") {
    return (
      <div style={{ ...box, textAlign: "center" }}>
        <h1 style={{ fontSize: "1.25rem" }}>{status === "paid" ? "이미 결제가 완료된 링크입니다" : "취소된 결제 링크입니다"}</h1>
        <p style={{ color: "#666" }}>문의사항은 판매자에게 연락해주세요.</p>
        {backUrl && <Link href={backUrl} style={{ color: "#7c3aed", fontWeight: 700 }}>방송으로 돌아가기</Link>}
      </div>
    );
  }

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    const invalid = pointError(points, amount, pointRatio, balance ?? 0);
    setError(invalid ?? "");
    if (invalid) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/pay/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, points }),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.error);
        return;
      }
      if (data.paid) {
        setPaidByPoints(true);
        return;
      }

      const { loadTossPayments } = await import("@tosspayments/tosspayments-sdk");
      const clientKey = (process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY || "")
        .trim()
        .replace(/^["']|["']$/g, "")
        .replace(/[​-‍﻿\u0000-\u001F]/g, "");
      const toss = await loadTossPayments(clientKey);
      await toss.payment({ customerKey: "GUEST" }).requestPayment({
        method: "CARD",
        amount: { currency: "KRW", value: data.amount },
        orderId: data.orderId,
        orderName: data.title,
        successUrl: `${window.location.origin}/pay/${id}/success${backUrl ? `?back=${encodeURIComponent(backUrl)}` : ""}`,
        failUrl: `${window.location.origin}/pay/${id}`,
        customerName: form.name.trim(),
        customerMobilePhone: form.phone.replace(/\D/g, ""),
      });
    } catch (err) {
      // 결제창을 닫은 경우는 오류로 보지 않음
      if (!(err && typeof err === "object" && "code" in err && (err as { code: string }).code === "USER_CANCEL")) {
        setError("결제창을 여는 중 문제가 발생했습니다. 다시 시도해주세요.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form style={box} onSubmit={pay}>
      <p style={{ color: "#7c3aed", fontWeight: 700, margin: 0 }}>아임모델 라이브 개인결제</p>
      <h1 style={{ fontSize: "1.3rem", margin: "0.5rem 0" }}>{title}</h1>
      <p style={{ fontSize: "1.6rem", fontWeight: 800, margin: "0.25rem 0 1rem" }}>
        {amount.toLocaleString()}원
      </p>

      <label style={label}>받는 분 이름</label>
      <input style={input} value={form.name} onChange={set("name")} required maxLength={50} autoComplete="name" />

      <label style={label}>휴대폰 번호</label>
      <input
        style={input}
        value={form.phone}
        onChange={set("phone")}
        required
        inputMode="numeric"
        placeholder="01012345678"
        autoComplete="tel"
      />

      <label style={label}>배송지 주소</label>
      <input
        style={input}
        value={form.address}
        onChange={set("address")}
        required
        maxLength={300}
        placeholder="도로명 주소와 동·호수까지 적어주세요"
        autoComplete="street-address"
      />

      <label style={label}>배송 메모 (선택)</label>
      <input style={input} value={form.deliveryMemo} onChange={set("deliveryMemo")} maxLength={200} />

      {pointRatio > 0 && (
        <div style={{ marginTop: "1.25rem", padding: "1rem", background: "#f5f3ff", borderRadius: 12 }}>
          {balance === null ? (
            <>
              <p style={{ margin: 0, fontWeight: 600 }}>포인트를 사용하시겠어요?</p>
              <p style={{ margin: "0.3rem 0 0.6rem", fontSize: "0.9rem", color: "#666" }}>
                로그인하면 보유한 포인트를 쓸 수 있어요.
              </p>
              <Link href={`/login?redirect=/pay/${id}`} style={{ color: "#7c3aed", fontWeight: 700 }}>
                로그인하고 포인트 쓰기
              </Link>
            </>
          ) : (
            <>
              <label htmlFor="pay-points" style={{ ...label, marginTop: 0 }}>포인트 사용</label>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  id="pay-points"
                  style={{ ...input, flex: 1, minWidth: 0 }}
                  value={pointsInput}
                  onChange={(e) => setPointsInput(e.target.value)}
                  inputMode="numeric"
                  placeholder="0"
                  disabled={max < MIN_POINTS}
                />
                <button
                  type="button"
                  onClick={() => setPointsInput(String(max))}
                  disabled={max < MIN_POINTS}
                  style={{ padding: "0 1rem", borderRadius: 10, border: "1px solid #7c3aed", background: "#fff", color: "#7c3aed", fontWeight: 700 }}
                >
                  최대
                </button>
              </div>
              <p style={{ margin: "0.5rem 0 0", fontSize: "0.9rem", color: "#666" }}>
                보유 {balance.toLocaleString()}P ·{" "}
                {max < MIN_POINTS
                  ? `${MIN_POINTS.toLocaleString()}P부터 사용할 수 있어요`
                  : `이 결제에 최대 ${max.toLocaleString()}P 사용 가능`}
              </p>
            </>
          )}
        </div>
      )}

      {error && <p style={{ color: "#dc2626", marginTop: "1rem" }}>{error}</p>}

      <button
        type="submit"
        disabled={busy}
        style={{
          width: "100%",
          marginTop: "1.5rem",
          padding: "1rem",
          fontSize: "1.1rem",
          fontWeight: 700,
          color: "#fff",
          background: busy ? "#a78bfa" : "#7c3aed",
          border: "none",
          borderRadius: 12,
          cursor: busy ? "default" : "pointer",
        }}
      >
        {busy ? "결제창 여는 중..." : cardAmount === 0 ? `${points.toLocaleString()}P로 결제하기` : `${cardAmount.toLocaleString()}원 결제하기`}
      </button>
    </form>
  );
}
