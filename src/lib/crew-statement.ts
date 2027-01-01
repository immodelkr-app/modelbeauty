// 크루에게 보내는 월 정산 내역서 (엑셀 한 장). 총 판매가·업체 공급가·아임모델 수익·고객 정보는 넣지 않는다

import { kstDate } from "@/lib/live-order-sheet";
import type { crewMonth, MonthInput } from "@/lib/crew-month";

export type StatementInput = MonthInput & { vendor: string | null };
type Cell = string | number;

export const statementName = (crew: string, month: string) => `${crew.trim()}_${month.slice(0, 4)}년${Number(month.slice(5))}월_정산내역.xlsx`;

export function statementRows(crew: string, m: ReturnType<typeof crewMonth<StatementInput>>, payDate: string): Cell[][] {
  const day = (b: StatementInput) => kstDate(b.scheduled_at);
  // 마감 뒤 반품 등으로 지금 매출이 마감 금액과 달라졌으면 방송별 매출은 비워 두고 마감 합계만 보여준다
  const salesMatch = m.list.reduce((t, b) => t + (b.orders.crewSales ?? 0), 0) === m.crewSales;
  const rows = m.list.map((b) => {
    const l = m.lines.find((x) => x.activity_id === b.id && !x.late);
    const items = l?.items ?? (m.closing ? [] : b.orders.items);
    const note = items.join(", ") || "판매 없음";
    return [day(b), b.crew_label, b.vendor ?? "", b.orders.hasSales && !b.orders.myFee && !l ? `${note} (정산금 확인 중)` : note, salesMatch ? b.orders.crewSales ?? 0 : "", l?.amount ?? 0, l?.tax ?? 0, (l?.amount ?? 0) - (l?.tax ?? 0)];
  });
  // 지난 정산 정정, 마감 뒤 삭제된 방송
  const rest = m.lines.filter((l) => l.late || !m.list.some((b) => b.id === l.activity_id)).map((l) => [l.date, l.label, "", l.late ? `지난 정산 정정 (${l.note})` : l.items.join(", "), "", l.amount, l.tax, l.amount - l.tax]);
  const extras: Cell[][] = [
    ...(m.carry ? [["", "지난달 이월", "", "", "", "", "", m.carry]] : []),
    ...[...m.entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date)).map((e) => [e.entry_date, e.reason, "", "", "", "", "", e.amount]),
  ];
  return [
    [`${crew.trim()} ${m.key.slice(0, 4)}년 ${m.label} 정산 내역`],
    [`${m.closing ? "정산 마감" : "마감 전 확인용"} · 지급 예정일 ${m.closing?.pay_date ?? payDate} · 단위: 원`],
    [],
    ["방송일", "방송", "브랜드", "정산에 들어간 상품", "크루판매 매출", "정산금(세전)", "원천세 3.3%", "내 정산금"],
    ...[...rows, ...rest].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ["방송 합계", "", "", "", m.crewSales, m.fee, m.tax, m.fee - m.tax],
    [],
    ...(extras.length ? [["날짜", "환불·차감 내용", "", "", "", "", "", "금액"], ...extras, []] : []),
    [m.net < 0 ? "지급 없음 (다음 달로 이월)" : "최종 지급액", "", "", "", "", "", "", m.net],
  ];
}
