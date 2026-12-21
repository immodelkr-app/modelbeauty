"use client";

// 제어실 🔨 라이브 경매 — 등록·진행 확인·취소, 낙찰자 결제 상태, 미결제 처리(유찰/차순위), 화면에서 내리기
// 낙찰자 결제 링크는 개인결제라서 문자 발송·환불은 💳 개인결제 화면에서 한다.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { UNPAID_POLICY_TEXT, won } from "@/lib/live-auction";

interface AdminAuction {
  id: string;
  title: string;
  status: "open" | "closed" | "cancelled";
  start_price: number;
  bid_step: number;
  max_price: number | null;
  winner_count: number;
  point_ratio: number;
  unpaid_policy: "void" | "next";
  current_price: number | null;
  top_count: number;
  bid_count: number;
  extensions_used: number;
  max_extensions: number;
  ms_left: number;
}
interface Payment {
  id: string;
  winner_nickname: string;
  winner_phone: string | null;
  amount: number;
  status: "pending" | "paid" | "canceled";
  pay_due_at: string;
  point_amount: number;
  payment_method: string | null;
  refunded_at: string | null;
  link_sent_at: string | null;
}
interface Data {
  auction: AdminAuction;
  bids: { nickname: string; amount: number; created_at: string }[];
  payments: Payment[];
}

const EMPTY_FORM = {
  title: "", startPrice: "", bidStep: "500", maxPrice: "", winnerCount: "1",
  pointRatio: "100", durationSec: "60", maxExtensions: "2", unpaidPolicy: "void",
};

function paymentLabel(p: Payment, now: number): { text: string; color: string; overdue: boolean } {
  if (p.status === "paid") {
    return { text: `결제 완료${p.point_amount ? ` (포인트 ${p.point_amount.toLocaleString()}P)` : ""}`, color: "#059669", overdue: false };
  }
  if (p.status === "canceled") return { text: p.refunded_at ? "결제 후 환불" : "미결제 처리됨", color: "#6b7280", overdue: false };
  const left = Date.parse(p.pay_due_at) - now;
  if (left <= 0) return { text: "결제 기한 지남", color: "#dc2626", overdue: true };
  return { text: `결제 대기 (${Math.ceil(left / 60000)}분 남음)`, color: "#b45309", overdue: false };
}

export default function AuctionPanel({ streamId, isLive }: { streamId: string; isLive: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [now, setNow] = useState(0);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/live/${streamId}/auction`);
      const json = await res.json();
      if (!json.success) return;
      const t = Date.now();
      setFetchedAt(t);
      setNow(t);
      setData(json.data);
    } catch (e) {
      console.error("[AuctionPanel]", e);
    }
  }, [streamId]);

  const open = data?.auction.status === "open";
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, open ? 2000 : 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh, open]);

  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [open]);

  const send = async (method: "POST" | "PATCH", body: object, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/live/${streamId}/auction`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!json.success) alert(json.error ?? "처리에 실패했습니다.");
      else if (json.result === "no_next") alert("넘길 차순위가 없어 유찰 처리했습니다.");
      else if (method === "POST") setForm(EMPTY_FORM);
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const n = (v: string) => Number(v.replace(/\D/g, ""));
    send("POST", {
      title: form.title,
      startPrice: n(form.startPrice),
      bidStep: n(form.bidStep),
      maxPrice: form.maxPrice ? n(form.maxPrice) : null,
      winnerCount: n(form.winnerCount),
      pointRatio: n(form.pointRatio),
      durationSec: n(form.durationSec),
      maxExtensions: n(form.maxExtensions),
      unpaidPolicy: form.unpaidPolicy,
    });
  };

  const set = (k: keyof typeof EMPTY_FORM) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [k]: e.target.value });
  const row = { display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8125rem", fontWeight: 600, color: "#374151" } as const;

  const a = data?.auction;
  const secLeft = a && open ? Math.max(0, Math.ceil((fetchedAt + a.ms_left - now) / 1000)) : 0;

  return (
    <div className="admin-card" style={{ marginTop: "1.5rem", padding: "1.5rem" }}>
      <h2 className="admin-card-title">🔨 라이브 경매</h2>
      <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
        마감 때 최고가를 부른 사람만 낙찰됩니다 (최대 낙찰 인원까지, 최고가 자리가 남으면 같은 금액으로 합류 가능).
        낙찰자는 30분 안에 결제하고, 문자 발송·환불은 <Link href="/admin/personal-payments">💳 개인결제</Link>에서 합니다.
      </p>

      {a && (
        <div style={{ background: open ? "#fff7ed" : "#f9fafb", border: "1px solid #fed7aa", borderRadius: 10, padding: "1rem", marginBottom: "1rem" }}>
          <div style={{ fontWeight: 700 }}>
            {a.title} · {open ? "진행 중" : a.status === "cancelled" ? "취소됨" : "마감"}
          </div>
          <div style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.375rem 0" }}>
            시작가 {won(a.start_price)} · 단위 {won(a.bid_step)}
            {a.max_price !== null && ` · 상한가 ${won(a.max_price)}`} · 낙찰 최대 {a.winner_count}명 · 포인트 {a.point_ratio}%
            · 연장 {a.extensions_used}/{a.max_extensions} · {UNPAID_POLICY_TEXT[a.unpaid_policy]}
          </div>
          {open && <div style={{ fontSize: "2.25rem", fontWeight: 800, color: "#dc2626", textAlign: "center" }}>{secLeft}초</div>}
          <div style={{ fontWeight: 700, margin: "0.375rem 0" }}>
            {a.current_price === null ? "아직 입찰 없음" : `최고가 ${won(a.current_price)} · ${a.top_count}/${a.winner_count}명 · 입찰 ${a.bid_count}건`}
          </div>

          {data.payments.length > 0 && (
            <div style={{ background: "#fff", borderRadius: 8, padding: "0.75rem", margin: "0.5rem 0", fontSize: "0.8125rem" }}>
              <div style={{ fontWeight: 700, marginBottom: "0.375rem" }}>낙찰자</div>
              {data.payments.map((p) => {
                const label = paymentLabel(p, now);
                return (
                  <div key={p.id} style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap", padding: "0.25rem 0" }}>
                    <strong>{p.winner_nickname}</strong>
                    <span>{p.winner_phone ?? "연락처 없음"}</span>
                    <span>{won(p.amount)}</span>
                    <span style={{ color: label.color }}>{label.text}</span>
                    {p.link_sent_at && <span style={{ color: "#6b7280" }}>문자 보냄</span>}
                    {label.overdue && (
                      <button
                        type="button"
                        disabled={busy}
                        className="admin-btn admin-btn-secondary admin-btn-sm"
                        onClick={() =>
                          send(
                            "PATCH",
                            { paymentId: p.id, action: "pass" },
                            a.unpaid_policy === "next"
                              ? `${p.winner_nickname}님의 낙찰을 취소하고 차순위에게 넘길까요?`
                              : `${p.winner_nickname}님의 낙찰을 유찰 처리할까요?`
                          )
                        }
                      >
                        {a.unpaid_policy === "next" ? "차순위 넘기기" : "유찰 처리"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {data.bids.length > 0 && (
            <details style={{ fontSize: "0.8125rem", margin: "0.5rem 0" }}>
              <summary>입찰 기록 (높은 금액 순, 최대 50건)</summary>
              {data.bids.map((b, i) => (
                <div key={i}>
                  {won(b.amount)} · {b.nickname} · {new Date(b.created_at).toLocaleTimeString("ko-KR")}
                </div>
              ))}
            </details>
          )}

          {open ? (
            <button type="button" disabled={busy} className="admin-btn admin-btn-secondary admin-btn-sm"
              onClick={() => send("PATCH", { auctionId: a.id, action: "cancel" }, "진행 중인 경매를 취소할까요? 낙찰자 없이 끝납니다.")}>
              경매 취소
            </button>
          ) : (
            <button type="button" disabled={busy} className="admin-btn admin-btn-secondary admin-btn-sm"
              onClick={() => send("PATCH", { auctionId: a.id, action: "archive" }, "시청자 화면에서 이 경매를 내릴까요? 결제 링크는 그대로 유지됩니다.")}>
              시청자 화면에서 내리기
            </button>
          )}
        </div>
      )}

      {!open && (
        <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <input className="admin-input" value={form.title} onChange={set("title")} placeholder="상품명" aria-label="상품명" maxLength={60} required />
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <label style={row}>시작가<input className="admin-input" inputMode="numeric" value={form.startPrice} onChange={set("startPrice")} required style={{ width: 110 }} />원</label>
            <label style={row}>입찰단위<input className="admin-input" inputMode="numeric" value={form.bidStep} onChange={set("bidStep")} required style={{ width: 90 }} />원</label>
            <label style={row}>상한가(선택)<input className="admin-input" inputMode="numeric" value={form.maxPrice} onChange={set("maxPrice")} style={{ width: 110 }} />원</label>
          </div>
          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
            <label style={row}>낙찰 인원
              <select className="admin-input" value={form.winnerCount} onChange={set("winnerCount")}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}명</option>)}
              </select>
            </label>
            <label style={row}>진행시간<input className="admin-input" inputMode="numeric" value={form.durationSec} onChange={set("durationSec")} required style={{ width: 70 }} />초</label>
            <label style={row}>최대 연장<input className="admin-input" inputMode="numeric" value={form.maxExtensions} onChange={set("maxExtensions")} required style={{ width: 50 }} />회</label>
            <label style={row}>포인트 사용 한도<input className="admin-input" inputMode="numeric" value={form.pointRatio} onChange={set("pointRatio")} required style={{ width: 60 }} />%</label>
          </div>
          <label style={row}>미결제 시
            <select className="admin-input" value={form.unpaidPolicy} onChange={set("unpaidPolicy")}>
              <option value="void">유찰 (그 자리는 비움)</option>
              <option value="next">차순위 넘기기 (다음으로 높게 부른 사람, 그 사람 금액)</option>
            </select>
          </label>
          <button type="submit" disabled={busy || !isLive} className="admin-btn admin-btn-primary" style={{ alignSelf: "flex-end" }}>
            {isLive ? "🔨 경매 시작" : "방송 중에만 시작 가능"}
          </button>
        </form>
      )}
    </div>
  );
}
