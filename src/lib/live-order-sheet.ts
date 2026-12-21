// ============================================================
// 구글폼 "아임모델 라이브 주문서" 원본 시트 → external_live_orders 변환
// Apps Script(scripts/live-order-sheet-sync.gs)가 보내는 한 행:
// [타임스탬프, 크루선택, 방송날짜, 상품명, 수량, 옵션, 단가, 합계, 입금확인, 발송여부]
// 고객 이름/연락처/주소는 스크립트에서부터 보내지 않는다.
// ============================================================

export type SheetOrderRow = {
  submitted_at: string | null;
  crew_label: string;
  broadcast_date: string | null;
  product_name: string | null;
  quantity_text: string | null;
  quantity: number | null;
  option_text: string | null;
  unit_price: number | null;
  total: number | null;
  paid: boolean;
  shipped: boolean;
};

const str = (v: unknown, max = 300) => {
  const s = v == null ? "" : String(v).trim();
  return s ? s.slice(0, max) : null;
};

// "2개", "15,000원", "#VALUE!" 같은 수기 입력값에서 정수만 뽑는다.
export function toInt(v: unknown): number | null {
  const m = String(v ?? "").replace(/[,\s원₩]/g, "").match(/^-?\d+/);
  if (!m) return null;
  const n = parseInt(m[0], 10);
  return Number.isSafeInteger(n) && Math.abs(n) < 2_000_000_000 ? n : null;
}

// "2026-12-03" 또는 "2026. 12. 3" → "2026-12-03"
export function toDate(v: unknown): string | null {
  const m = String(v ?? "").match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return null;
  const [, y, mo, d] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

// 원본 시트 N열 수식과 같은 값: 카드 수수료 4.4%(4%+부가세, 실입금 140,000→133,840 확인), 택배비 4,000원(같은 방송날짜+연락처 첫 주문에만)
const CARD_NET_RATE = 0.956;
export const SHIP_FEE = 4000;

// 입금금액(M열)과 실금액(N열)의 차이로 이 주문에서 빠진 택배비를 구한다 (0 또는 4,000, 알 수 없으면 null).
// shortcut: 수수료율·택배비를 시트 수식과 따로 들고 있음 — 시트 값을 바꾸면 여기도 변경 (안 바꾸면 화면에 '확인 필요'로 표시)
export function shipFeeOf(paidAmount: number | null, net: number | null): number | null {
  if (paidAmount == null || net == null) return null;
  for (const gross of [paidAmount, paidAmount * CARD_NET_RATE]) {
    for (const fee of [0, SHIP_FEE]) if (Math.abs(gross - fee - net) <= 1) return fee; // ±1원: 반올림 차이
  }
  return null;
}

type Amounts = Pick<SheetOrderRow, "unit_price" | "total" | "paid">;

// 방송별 거래조건. 비율(%)은 총 판매가(입금금액 - 택배비) 기준, crewRate = 출연 크루 전체 몫
export type Terms = { crewRate: number | null; houseRate: number | null; crewCount: number; payout: number | null };

// 입금완료 주문 → 판매가·정산 금액. 조건이 입력되지 않아 계산할 수 없는 값은 null.
export function settlementOf(orders: Amounts[], t: Terms) {
  let gross = 0, ship = 0, net = 0;
  for (const o of orders) {
    if (!o.paid || o.total == null) continue;
    gross += o.unit_price ?? o.total;
    ship += shipFeeOf(o.unit_price, o.total) ?? 0;
    net += o.total;
  }
  const sale = gross - ship;
  const cardFee = sale - net;
  const each = t.crewRate != null && t.crewCount > 0 ? Math.round((sale * t.crewRate) / 100 / t.crewCount) : null;
  const crewTotal = each != null ? each * t.crewCount : null;
  // 실제 지급액이 없으면 판매가에서 수수료를 뺀 나머지로 예상
  const vendor = t.payout ?? (crewTotal != null && t.houseRate != null ? sale - crewTotal - Math.round((sale * t.houseRate) / 100) : null);
  const house = crewTotal != null && vendor != null ? sale - vendor - crewTotal - cardFee : null; // 카드 수수료는 아임모델 부담
  return { gross, ship, sale, cardFee, each, crewTotal, vendor, house };
}

const toBool = (v: unknown) => String(v ?? "").trim().toLowerCase() === "true";

export function parseSheetRow(cells: unknown[]): SheetOrderRow | null {
  const ts = str(cells[0]);
  if (!ts) return null; // 빈 행(체크박스만 있는 행) 건너뜀
  const parsedTs = Date.parse(ts);
  const quantity = toInt(cells[4]);
  const unit = toInt(cells[6]);
  const total = toInt(cells[7]) ?? (quantity != null && unit != null ? quantity * unit : null);
  return {
    submitted_at: Number.isNaN(parsedTs) ? null : new Date(parsedTs).toISOString(),
    crew_label: str(cells[1], 100) ?? "",
    broadcast_date: toDate(cells[2]),
    product_name: str(cells[3]),
    quantity_text: str(cells[4], 50),
    quantity,
    option_text: str(cells[5]),
    unit_price: unit,
    total,
    paid: toBool(cells[8]),
    shipped: toBool(cells[9]),
  };
}
