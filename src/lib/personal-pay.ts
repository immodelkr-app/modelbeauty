export const MIN_POINTS = 1000;

/** 이 링크에서 쓸 수 있는 최대 포인트 (관리자가 정한 한도와 보유 포인트 중 작은 쪽) */
export function maxPoints(amount: number, ratio: number, balance: number): number {
  return Math.max(0, Math.min(Math.floor((amount * ratio) / 100), balance));
}

/** 문제가 있으면 안내 문구, 없으면 null */
export function pointError(points: number, amount: number, ratio: number, balance: number): string | null {
  if (points === 0) return null;
  if (!Number.isInteger(points) || points < MIN_POINTS) return `포인트는 ${MIN_POINTS.toLocaleString()}P부터 사용할 수 있습니다.`;
  const max = maxPoints(amount, ratio, balance);
  if (points > max) return `이 결제에는 최대 ${max.toLocaleString()}P까지 사용할 수 있습니다.`;
  const card = amount - points;
  // 토스 최소 결제금액 100원
  if (card > 0 && card < 100) return "카드 결제 금액이 100원보다 적습니다. 포인트를 조금 줄여주세요.";
  return null;
}
