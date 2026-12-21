// 아임모델 라이브 전용 경매 — 시청자·관리자 공용 타입과 표시 도우미

export interface LiveAuction {
  id: string;
  status: "open" | "closed" | "cancelled" | "archived";
  title: string;
  startPrice: number;
  bidStep: number;
  maxPrice: number | null;
  winnerCount: number;
  unpaidPolicy: "void" | "next";
  currentPrice: number | null;
  topCount: number; // 현재 최고가를 부른 사람 수
  topBidders: string[]; // 최고가 입찰자 닉네임 (가림, 입찰 순)
  /** 같은 금액으로 최고가에 합류할 수 있으면 그 금액 */
  joinPrice: number | null;
  /** 혼자 새 최고가가 되는 최소 금액 (처음엔 시작가) */
  raisePrice: number;
  bidCount: number;
  msLeft: number;
  extensionsLeft: number;
  inTop: boolean; // 내가 현재 최고가 자리에 있음 → 다시 부를 수 없음
  myBest: number | null;
  /** 내가 낙찰자일 때만 */
  myPayment: { id: string; amount: number; status: "pending" | "paid" | "canceled"; dueMsLeft: number } | null;
}

/** 김철수 → 김**, 민 → 민* */
export function maskNickname(name: string): string {
  const chars = [...name];
  return chars[0] + "*".repeat(Math.max(1, Math.min(chars.length - 1, 4)));
}

export const UNPAID_POLICY_TEXT = {
  void: "낙찰자가 30분 안에 결제하지 않으면 그 자리는 유찰돼요.",
  next: "낙찰자가 30분 안에 결제하지 않으면 차순위에게 넘어가요.",
};

export const won = (n: number) => `${n.toLocaleString()}원`;
