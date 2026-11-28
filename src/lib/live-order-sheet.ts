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
