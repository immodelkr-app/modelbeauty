"use client";

// 시청자용 가위바위보 카드 (.game-*, .rps-* 스타일은 LiveRoomClient의 전역 스타일)

import { useState } from "react";
import { RPS_EMOJI, RPS_LABEL, RPS_PICKS, type RpsPick } from "@/lib/rps";
import { useRpsGame } from "./useRpsGame";

const RESULT_TEXT = { win: "🎉 이겼어요! 통과", tie: "😢 비겼어요… 탈락", lose: "😢 졌어요… 탈락" };

interface Props {
  streamId: string;
  hostName: string;
  isLoggedIn: boolean;
}

export default function RpsGameCard({ streamId, hostName, isLoggedIn }: Props) {
  const { game, pickSec, hostSec, refresh } = useRpsGame(streamId);
  const [submitting, setSubmitting] = useState<RpsPick | null>(null);
  const [error, setError] = useState<{ round: number; text: string } | null>(null);

  if (!game || game.status === "cancelled") return null;

  if (game.status === "ended") {
    return (
      <div className="game-banner ended">
        <div className="game-banner-title">🏆 가위바위보 최종 승자: {game.survivors.map((s) => s.nickname).join(", ")}</div>
        <div className="game-banner-prize">경품: {game.prizeLabel}</div>
        {game.isSurvivor && <div className="game-result winner">🎉 축하합니다! 당첨되셨어요</div>}
      </div>
    );
  }

  const handlePick = async (pick: RpsPick) => {
    if (!isLoggedIn) {
      window.location.assign(`/login?redirect=/live/${streamId}`);
      return;
    }
    setSubmitting(pick);
    setError(null);
    try {
      const res = await fetch(`/api/live/${streamId}/game/pick`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: game.id, round: game.round, pick }),
      });
      const { success, error: message } = await res.json();
      if (!success) setError({ round: game.round, text: message ?? "선택에 실패했어요. 다시 눌러주세요." });
      await refresh();
    } catch {
      setError({ round: game.round, text: "네트워크 오류가 발생했어요. 다시 눌러주세요." });
    } finally {
      setSubmitting(null);
    }
  };

  const myPickText = game.myPick && `내 선택: ${RPS_EMOJI[game.myPick]} ${RPS_LABEL[game.myPick]}`;

  return (
    <div className="game-banner">
      <div className="game-banner-title">
        ✊✌️✋ {hostName}님과 가위바위보{game.round > 0 && ` · ${game.round}라운드`}
      </div>
      <div className="game-banner-prize">
        🎁 경품: {game.prizeLabel} · 최종 {game.winnerTarget}명
      </div>

      {game.roundStatus === "idle" ? (
        <div className="game-result">곧 1라운드가 시작돼요! 시작되면 10초 안에 하나를 고르세요</div>
      ) : game.roundStatus === "picking" && pickSec > 0 ? (
        <>
          <div className="rps-count">{pickSec}</div>
          {!game.eligible ? (
            <div className="game-result">생존자들의 대결을 지켜봐 주세요 👀</div>
          ) : myPickText ? (
            <div className="game-result">{myPickText} — 선택 완료!</div>
          ) : (
            <div className="rps-picks">
              {RPS_PICKS.map((p) => (
                <button key={p} type="button" className="rps-pick" disabled={submitting !== null} onClick={() => handlePick(p)}>
                  <span>{RPS_EMOJI[p]}</span>
                  {submitting === p ? "선택 중" : RPS_LABEL[p]}
                </button>
              ))}
            </div>
          )}
        </>
      ) : game.roundStatus === "picking" ? (
        <>
          <div className="rps-count">{hostSec}</div>
          <div className="game-result">마감! {hostName}님의 선택은…? 🥁</div>
          {myPickText && <div className="game-banner-prize">{myPickText}</div>}
        </>
      ) : (
        <>
          <div className="game-result">
            {hostName}님의 선택: {game.hostPick && `${RPS_EMOJI[game.hostPick]} ${RPS_LABEL[game.hostPick]}`}
          </div>
          <div className={`game-result${game.myResult === "win" ? " winner" : ""}`}>
            {game.lastRoundSurvivors === 0
              ? "이긴 사람이 없어 무효! 같은 멤버로 다시 한 번 🔁"
              : game.myResult
              ? RESULT_TEXT[game.myResult]
              : `생존 ${game.survivorCount}명!`}
          </div>
        </>
      )}

      {error?.round === game.round && (
        <div className="game-result" role="alert">
          {error.text}
        </div>
      )}
      <div className="game-banner-count">
        👥 {game.pickCount}명 선택{game.survivorCount !== null && ` · 생존 ${game.survivorCount}명`}
      </div>
    </div>
  );
}
