"use client";

// 시청자용 라이브 경매 카드 (.game-*, .rps-* 스타일은 LiveRoomClient의 전역 스타일)
// 남은 시간은 서버가 ms로 주고, 0초가 되면 다시 불러 서버가 마감을 확정하게 한다.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { UNPAID_POLICY_TEXT, won, type LiveAuction } from "@/lib/live-auction";

interface Props {
  streamId: string;
  isLoggedIn: boolean;
}

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export default function AuctionCard({ streamId, isLoggedIn }: Props) {
  const [state, setState] = useState<{ a: LiveAuction; endsAt: number; dueAt: number } | null>(null);
  const [now, setNow] = useState(0);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}/auction`);
      const { success, data } = (await res.json()) as { success: boolean; data: LiveAuction | null };
      if (!success) return;
      const t = Date.now();
      setNow(t);
      setState(data && { a: data, endsAt: t + data.msLeft, dueAt: t + (data.myPayment?.dueMsLeft ?? 0) });
    } catch (e) {
      console.error("[AuctionPoll]", e);
    }
  }, [streamId]);

  const a = state?.a;
  const open = a?.status === "open";
  const msLeft = state ? Math.max(0, state.endsAt - now) : 0;
  const dueLeft = state ? Math.max(0, state.dueAt - now) : 0;

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, open ? 1500 : 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh, open]);

  const ticking = open || a?.myPayment?.status === "pending";
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [ticking]);

  // 0초가 되면 바로 다시 불러 마감 확정
  useEffect(() => {
    if (!open || msLeft > 0) return;
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [open, msLeft, refresh]);

  if (!a) return null;

  const bid = async (value: number) => {
    if (!isLoggedIn) {
      window.location.assign(`/login?redirect=/live/${streamId}`);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/live/${streamId}/auction/bid`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auctionId: a.id, amount: value }),
      });
      const { success, error } = await res.json();
      setMessage(success ? `${won(value)} 입찰 완료!` : (error ?? "입찰에 실패했어요."));
      if (success) setAmount("");
    } catch {
      setMessage("네트워크 오류가 발생했어요. 다시 눌러주세요.");
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const typed = Number(amount.replace(/\D/g, ""));
  const raiseValue = typed >= a.raisePrice ? typed : a.raisePrice;
  const overMax = a.maxPrice !== null && raiseValue > a.maxPrice;
  const pay = a.myPayment;

  return (
    <div className={`game-banner${open ? "" : " ended"}`}>
      <div className="game-banner-title">🔨 라이브 경매 · {a.title}</div>
      <div className="game-banner-prize">
        최고가 낙찰 최대 {a.winnerCount}명 · 입찰단위 {won(a.bidStep)}
        {a.maxPrice !== null && ` · 상한가 ${won(a.maxPrice)}`}
      </div>
      <div className="game-banner-prize">{UNPAID_POLICY_TEXT[a.unpaidPolicy]}</div>

      {open ? (
        <>
          <div className="rps-count">{mmss(msLeft)}</div>
          <div className="game-result">
            {a.currentPrice === null ? (
              `시작가 ${won(a.startPrice)}`
            ) : (
              <>
                현재 최고가 {won(a.currentPrice)} · {a.topCount}/{a.winnerCount}명
                <div className="game-banner-count">{a.topBidders.join(", ")}</div>
              </>
            )}
          </div>

          {a.inTop ? (
            <div className="game-result winner">✓ 최고가에 참여 중이에요. 다른 분이 더 높게 부르면 다시 입찰할 수 있어요.</div>
          ) : (
            <>
              {a.joinPrice !== null && (
                <div className="rps-picks">
                  <button type="button" className="rps-pick" disabled={busy || msLeft === 0} onClick={() => bid(a.joinPrice!)}>
                    같은 금액 {won(a.joinPrice)}으로 참여 ({a.winnerCount - a.topCount}자리 남음)
                  </button>
                </div>
              )}
              <div className="rps-picks">
                <input
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
                  placeholder={`${a.raisePrice.toLocaleString()}원부터`}
                  aria-label="입찰 금액"
                  style={{
                    flex: 1, minWidth: 0, padding: "0.625rem", borderRadius: 12, border: "1px solid rgba(255,255,255,0.25)",
                    background: "rgba(0,0,0,0.3)", color: "#fff", fontSize: "0.875rem",
                  }}
                />
                <button type="button" className="rps-pick" disabled={busy || msLeft === 0 || overMax} onClick={() => bid(raiseValue)}>
                  {busy ? "입찰 중" : `${won(raiseValue)} 입찰`}
                </button>
              </div>
              {overMax && <div className="game-banner-count">상한가 {won(a.maxPrice!)}보다 높게 부를 수 없어요.</div>}
            </>
          )}
          {a.myBest !== null && !a.inTop && <div className="game-banner-count">내 최고 입찰 {won(a.myBest)}</div>}
        </>
      ) : (
        <>
          <div className="game-result">
            {a.currentPrice === null ? "입찰자가 없어 유찰됐어요." : `경매 종료 · 낙찰가 ${won(a.currentPrice)}`}
          </div>
          {pay?.status === "pending" && dueLeft > 0 && (
            <>
              <div className="game-result winner">🎉 낙찰을 축하드려요! {won(pay.amount)}</div>
              <div className="rps-count">{mmss(dueLeft)}</div>
              <div className="rps-picks">
                <Link href={`/pay/${pay.id}`} className="rps-pick" style={{ textAlign: "center", textDecoration: "none" }}>
                  30분 안에 결제하기
                </Link>
              </div>
            </>
          )}
          {pay?.status === "pending" && dueLeft === 0 && <div className="game-result">결제 기한(30분)이 지났어요.</div>}
          {pay?.status === "paid" && <div className="game-result winner">✓ 결제가 완료됐어요.</div>}
          {pay?.status === "canceled" && <div className="game-result">낙찰이 취소됐어요.</div>}
        </>
      )}

      {message && (
        <div className="game-result" role="alert">
          {message}
        </div>
      )}
      <div className="game-banner-count">👥 입찰 {a.bidCount}건{open && a.extensionsLeft > 0 && " · 마감 10초 전 입찰 시 10초 연장"}</div>
    </div>
  );
}
