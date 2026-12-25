// 크루 월 매출 합계 — 크루 홈, 마이페이지 카드, 관리자 환불·차감 기록이 같은 식을 쓴다 (확정 방송, 입금완료 주문 기준)

export type MonthInput = {
  status: string;
  scheduled_at: string;
  orders: { hasSales: boolean; crewSales: number | null; myFee: { amount: number; tax: number } | null };
};
export type Adjustment = { id: string; entry_date: string; amount: number; reason: string };

/** ago = 0 이번 달, 1 지난달. net = 이월 + 정산금 - 원천세 + 환불·차감. 마이너스로 끝난 달만 다음 달로 이월한다 (플러스는 그 달에 지급한 것으로 본다) */
export function crewMonth<T extends MonthInput>(broadcasts: T[], ago: number, adjustments: Adjustment[] = [], now = new Date()) {
  const m = new Date(now.getFullYear(), now.getMonth() - ago, 1);
  const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
  const list = broadcasts.filter((b) => {
    const d = new Date(b.scheduled_at);
    return ["scheduled", "done"].includes(b.status) && d.getTime() <= now.getTime() && d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
  });
  const fee = list.reduce((t, b) => t + (b.orders.myFee?.amount ?? 0), 0);
  const tax = list.reduce((t, b) => t + (b.orders.myFee?.tax ?? 0), 0);
  const entries = adjustments.filter((a) => a.entry_date.startsWith(key));
  const adjust = entries.reduce((t, a) => t + a.amount, 0);
  const carry: number = adjustments.some((a) => a.entry_date.slice(0, 7) < key) ? Math.min(0, crewMonth(broadcasts, ago + 1, adjustments, now).net) : 0;
  return {
    label: `${m.getMonth() + 1}월`,
    list,
    crewSales: list.reduce((t, b) => t + (b.orders.crewSales ?? 0), 0),
    fee,
    tax,
    entries,
    adjust,
    carry,
    net: carry + fee - tax + adjust,
    pending: list.filter((b) => b.orders.hasSales && !b.orders.myFee).length,
  };
}
