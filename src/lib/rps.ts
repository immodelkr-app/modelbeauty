export const RPS_PICKS = ["scissors", "rock", "paper"] as const;
export type RpsPick = (typeof RPS_PICKS)[number];
export const RPS_EMOJI: Record<RpsPick, string> = { scissors: "✌️", rock: "✊", paper: "✋" };
export const RPS_LABEL: Record<RpsPick, string> = { scissors: "가위", rock: "바위", paper: "보" };

export const isRpsPick = (v: unknown): v is RpsPick => RPS_PICKS.includes(v as RpsPick);

export interface RpsGame {
  id: string;
  status: "active" | "ended" | "cancelled";
  prizeLabel: string;
  winnerTarget: number;
  round: number;
  roundStatus: "idle" | "picking" | "revealed";
  /** 응답 시점의 남은 시간 — 기기 시계가 틀려도 카운트다운이 맞도록 시각 대신 잔여 ms를 내려준다 */
  pickMsLeft: number;
  hostMsLeft: number;
  hostPick: RpsPick | null;
  hostAuto: boolean;
  pickCount: number;
  survivorCount: number | null;
  lastRoundParticipants: number | null;
  lastRoundSurvivors: number | null;
  /** 현재 생존자 (종료된 게임이면 최종 당첨자) */
  survivors: { nickname: string; couponIssueStatus: "not_applicable" | "pending" | "issued" | "failed" }[];
  /** 아래는 로그인한 본인 기준 */
  eligible: boolean;
  isSurvivor: boolean;
  myPick: RpsPick | null;
  myResult: "win" | "lose" | "tie" | null;
}
