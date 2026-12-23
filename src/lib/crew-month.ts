// 크루 월 매출 합계 — 크루 홈과 마이페이지 카드가 같은 식을 쓴다 (확정 방송, 입금완료 주문 기준)

type MonthInput = {
  status: string;
  scheduled_at: string;
  orders: { hasSales: boolean; crewSales: number | null; myFee: { amount: number; tax: number } | null };
};

/** ago = 0 이번 달, 1 지난달 */
export function crewMonth<T extends MonthInput>(broadcasts: T[], ago: number, now = new Date()) {
  const m = new Date(now.getFullYear(), now.getMonth() - ago, 1);
  const list = broadcasts.filter((b) => {
    const d = new Date(b.scheduled_at);
    return ["scheduled", "done"].includes(b.status) && d.getTime() <= now.getTime() && d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth();
  });
  return {
    label: `${m.getMonth() + 1}월`,
    list,
    crewSales: list.reduce((t, b) => t + (b.orders.crewSales ?? 0), 0),
    fee: list.reduce((t, b) => t + (b.orders.myFee?.amount ?? 0), 0),
    tax: list.reduce((t, b) => t + (b.orders.myFee?.tax ?? 0), 0),
    pending: list.filter((b) => b.orders.hasSales && !b.orders.myFee).length,
  };
}
