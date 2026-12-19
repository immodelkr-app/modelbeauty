"use client";

import { useState } from "react";
import { useRpsGame } from "@/components/live/useRpsGame";
import { RPS_EMOJI, RPS_LABEL, RPS_PICKS } from "@/lib/rps";

interface Props {
  streamId: string;
  isLive: boolean;
  couponTemplates: { id: string; name: string }[];
  couponTemplatesLoading: boolean;
}

export default function RpsGamePanel({ streamId, isLive, couponTemplates, couponTemplatesLoading }: Props) {
  const { game, pickSec, hostSec, refresh } = useRpsGame(streamId);
  const [prizeLabel, setPrizeLabel] = useState("");
  const [winnerTarget, setWinnerTarget] = useState("2");
  const [couponTemplateId, setCouponTemplateId] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (method: "POST" | "PATCH", body: object) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/live/${streamId}/game`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const { success, error } = await res.json();
      if (!success) alert(error ?? "처리에 실패했습니다.");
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
    if (!prizeLabel.trim()) {
      alert("경품 설명을 입력해 주세요. (예: 배송비 무료 쿠폰)");
      return;
    }
    send("POST", { prizeLabel, couponTemplateId, winnerTarget: Number(winnerTarget) });
  };

  const handleFinish = () => {
    if (!game || !confirm(`현재 생존자 ${game.survivorCount}명을 최종 당첨자로 발표할까요?\n자동 발급 쿠폰을 지정했다면 전원에게 발급됩니다.`)) return;
    send("PATCH", { gameId: game.id, action: "finish" });
  };

  const handleCancel = () => {
    if (!game || !confirm("진행 중인 게임을 취소할까요?")) return;
    send("PATCH", { gameId: game.id, action: "cancel" });
  };

  const hostTurn = game?.roundStatus === "picking" && pickSec === 0;
  const handDisabled = busy || !hostTurn || hostSec === 0;
  const canFinish = game?.roundStatus === "revealed" && game.survivorCount !== null;
  const shouldFinish = canFinish && game.survivorCount! <= game.winnerTarget;

  return (
    <div className="admin-card" style={{ marginTop: "1.5rem", padding: "1.5rem" }}>
      <h2 className="admin-card-title">✊ 미니게임 — 가위바위보</h2>
      <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
        라운드를 시작하면 고객이 먼저 10초 안에 고르고, 마감 후 5초 안에 진행자가 고릅니다. 5초가 지나면 자동 선택됩니다.
        이긴 고객만 다음 라운드에 올라갑니다.
      </p>

      {game?.status === "active" ? (
        <div style={{ background: "#fdf2f8", border: "1px solid #fbcfe8", borderRadius: "10px", padding: "1rem" }}>
          <div style={{ fontWeight: 700 }}>
            {game.round > 0 ? `${game.round}라운드` : "대기 중"} · 경품: {game.prizeLabel}
          </div>
          <div style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.375rem 0 0.75rem" }}>
            선택 {game.pickCount}명 · 생존 {game.survivorCount ?? "-"}명 · 최종 목표 {game.winnerTarget}명
          </div>

          {game.roundStatus === "picking" ? (
            <>
              <div style={{ textAlign: "center", marginBottom: "0.75rem" }}>
                <div style={{ fontSize: "2.5rem", fontWeight: 800, color: "#dc2626", lineHeight: 1 }}>{hostTurn ? hostSec : pickSec}</div>
                <div style={{ fontSize: "0.875rem", fontWeight: 700, marginTop: "0.375rem" }}>
                  {!hostTurn ? "고객이 고르는 중…" : hostSec > 0 ? "👇 지금 고르세요!" : "시간 초과 — 자동 선택 중…"}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.5rem" }}>
                {RPS_PICKS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => send("PATCH", { gameId: game.id, action: "reveal", pick: p })}
                    disabled={handDisabled}
                    style={{
                      flex: 1, padding: "0.875rem 0", borderRadius: "12px", border: "2px solid #f9a8d4", background: "#fff",
                      color: "#111827", fontWeight: 700, cursor: handDisabled ? "not-allowed" : "pointer", opacity: handDisabled ? 0.35 : 1,
                    }}
                  >
                    <span style={{ display: "block", fontSize: "2rem", lineHeight: 1.2 }}>{RPS_EMOJI[p]}</span>
                    {RPS_LABEL[p]}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              {game.roundStatus === "revealed" && game.hostPick && (
                <div style={{ background: "#fff", borderRadius: "8px", padding: "0.75rem", marginBottom: "0.75rem", fontSize: "0.8125rem" }}>
                  <strong>
                    진행자 {RPS_EMOJI[game.hostPick]} {RPS_LABEL[game.hostPick]}
                    {game.hostAuto && " (시간 초과 자동 선택)"}
                  </strong>
                  <div style={{ marginTop: "0.25rem" }}>
                    참여 {game.lastRoundParticipants}명 →{" "}
                    {game.lastRoundSurvivors === 0 ? "이긴 사람 없음, 무효 (같은 멤버로 다시)" : `생존 ${game.lastRoundSurvivors}명`}
                  </div>
                  {game.survivors.length > 0 && (
                    <div style={{ marginTop: "0.25rem", color: "#6b7280" }}>생존자: {game.survivors.map((s) => s.nickname).join(", ")}</div>
                  )}
                </div>
              )}
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => send("PATCH", { gameId: game.id, action: "start" })}
                  disabled={busy || !isLive}
                  className={`admin-btn ${shouldFinish ? "admin-btn-secondary" : "admin-btn-primary"}`}
                >
                  ▶ {game.round + 1}라운드 시작
                </button>
                {canFinish && (
                  <button
                    type="button"
                    onClick={handleFinish}
                    disabled={busy}
                    className={`admin-btn ${shouldFinish ? "admin-btn-primary" : "admin-btn-secondary"}`}
                  >
                    🏆 당첨 발표 ({game.survivorCount}명)
                  </button>
                )}
              </div>
            </>
          )}

          <button type="button" onClick={handleCancel} disabled={busy} className="admin-btn admin-btn-secondary admin-btn-sm" style={{ marginTop: "0.75rem" }}>
            게임 취소
          </button>
        </div>
      ) : (
        <>
          {game?.status === "ended" && (
            <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "10px", padding: "0.75rem 1rem", marginBottom: "1rem", fontSize: "0.8125rem" }}>
              <div style={{ marginBottom: "0.375rem" }}>
                🏆 지난 게임 당첨 ({game.survivors.length}명) · 경품: {game.prizeLabel}
              </div>
              {game.survivors.map((w, i) => (
                <div key={i}>
                  <strong>{w.nickname}</strong>
                  {w.couponIssueStatus === "issued" && <span style={{ color: "#059669", marginLeft: "0.5rem" }}>✓ 쿠폰 자동 발급 완료</span>}
                  {w.couponIssueStatus === "pending" && <span style={{ color: "#b45309", marginLeft: "0.5rem" }}>쿠폰 발급 확인 중</span>}
                  {w.couponIssueStatus === "failed" && <span style={{ color: "#dc2626", marginLeft: "0.5rem" }}>⚠ 쿠폰 발급 실패 — 수동 발급 필요</span>}
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCreate} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <label style={{ display: "flex", gap: "0.5rem", alignItems: "center", fontSize: "0.8125rem", fontWeight: 600, color: "#374151" }}>
              최종 당첨 인원
              <input
                className="admin-input"
                type="number"
                min={1}
                required
                value={winnerTarget}
                onChange={(e) => setWinnerTarget(e.target.value)}
                style={{ width: "70px", textAlign: "center" }}
              />
              명
            </label>
            <input
              className="admin-input"
              value={prizeLabel}
              onChange={(e) => setPrizeLabel(e.target.value)}
              placeholder="경품 설명 (예: 배송비 무료 쿠폰, 20% 할인 쿠폰)"
              aria-label="경품 설명"
              maxLength={60}
            />
            <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "#6b7280" }}>
              자동 발급할 쿠폰 (선택 — 아임모델 공화국 쿠폰 템플릿)
              <select
                className="admin-input"
                value={couponTemplateId}
                onChange={(e) => setCouponTemplateId(e.target.value)}
                style={{ marginTop: "0.375rem" }}
              >
                <option value="">쿠폰 자동발급 안 함 (수동 처리)</option>
                {couponTemplatesLoading ? (
                  <option disabled>불러오는 중...</option>
                ) : (
                  couponTemplates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))
                )}
              </select>
            </label>
            <button type="submit" disabled={busy || !isLive} className="admin-btn admin-btn-primary" style={{ alignSelf: "flex-end" }}>
              {isLive ? "✊ 게임 열기" : "방송 중에만 시작 가능"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
