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
  /** 앱 주문서만: 결제수단과 이 주문이 낸 택배비 (구글폼 주문은 금액 차이로 추정) */
  card?: boolean;
  ship?: number;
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

export const shipOf = (o: Pick<SheetOrderRow, "unit_price" | "total" | "ship">) => o.ship ?? shipFeeOf(o.unit_price, o.total);

/** 소득세 3%, 지방소득세는 소득세의 10%. 신고 기준대로 각각 10원 미만 버림 */
export const incomeTaxOf = (fee: number) => Math.max(0, Math.floor((fee * 3) / 1000) * 10);
export const localTaxOf = (fee: number) => Math.floor(incomeTaxOf(fee) / 100) * 10;
/** 크루 수수료 원천징수 3.3% (소득세 + 지방소득세). 결제 방법·업체와 상관없이 모든 방송에 적용, 크루 1명·방송 1건 단위 */
export const withholdingOf = (fee: number | null) => (fee ? incomeTaxOf(fee) + localTaxOf(fee) : 0);

type Amounts = Pick<SheetOrderRow, "unit_price" | "total" | "paid" | "card" | "ship">;

// 계산서 미발급 업체 방송의 크루 수수료율 기본값 (판매가의 %, joint* = 공동 방송 1인당). 카드 비율은 startDate 방송부터
export type CrewRates = { startDate: string; soloCash: number; soloCard: number; jointCash: number; jointCard: number; cardFee: number };
export const CREW_RATES_KEY = "crew_rates"; // system_settings
export const CREW_RATES_DEFAULT: CrewRates = { startDate: "2026-12-29", soloCash: 18, soloCard: 10, jointCash: 10, jointCard: 8, cardFee: 4.4 };

/** 잘못된 값이 하나라도 있으면 null (금액이 걸린 설정이라 조용히 고치지 않는다) */
export function parseRates(v: unknown): CrewRates | null {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const startDate = String(o.startDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(Date.parse(startDate))) return null;
  const out = { startDate } as CrewRates;
  for (const k of ["soloCash", "soloCard", "jointCash", "jointCard", "cardFee"] as const) {
    const n = String(o[k] ?? "").trim() === "" ? NaN : Number(o[k]);
    if (!(n >= 0 && n <= (k.startsWith("joint") ? 50 : 100))) return null;
    out[k] = n;
  }
  return out;
}

/** 업체별 단독 방송 크루 비율: 빈값 = null(공통 설정), 잘못된 값 = undefined */
export function parseSoloRate(v: unknown): number | null | undefined {
  if (v == null || String(v).trim() === "") return null;
  const n = Number(v);
  return n >= 0 && n <= 100 ? n : undefined;
}

/** 방송 한 건의 비율 기본값 (출연 크루 전체 몫). invoice = 부가세가 공급가에 따로 붙는 계산서 업체로, 총 수수료의 65%(단독)·70%(2인). soloCash·soloCard = 업체별 단독 비율 (없으면 공통 설정) */
export function defaultRates(r: CrewRates, b: { date: string; crewCount: number; invoice: boolean; feeTotal: number; soloCash?: number | null; soloCard?: number | null }) {
  if (b.crewCount !== 1 && b.crewCount !== 2) return { crew: null, card: null, cardFee: null };
  const solo = b.crewCount === 1;
  if (b.invoice && !(solo && b.soloCash != null)) return { crew: Number(((b.feeTotal * (solo ? 65 : 70)) / 100).toFixed(4)), card: null, cardFee: null };
  const card = !!b.date && b.date >= r.startDate;
  return { crew: solo ? b.soloCash ?? r.soloCash : r.jointCash * 2, card: card ? (solo ? b.soloCard ?? r.soloCard : r.jointCard * 2) : null, cardFee: card ? r.cardFee : null };
}

// 방송별 거래조건. 비율(%)은 총 판매가(입금금액 - 택배비) 기준, crewRate = 출연 크루 전체 몫
// cardCrewRate가 있으면 카드 주문은 그 비율로, 주문별로 계산해 더하고 예상 부가세까지 뺀다
// invoice = 세금계산서를 받는 업체: 실제 보낸 금액(부가세를 합친 공급가 - 예치금)의 1/11을 부가세에서 공제. 부가세 포함·별도 모두 같다
export type Terms = { crewRate: number | null; houseRate: number | null; crewCount: number; payout: number | null; cardCrewRate?: number | null; invoice?: boolean; deposit?: number };

// 입금완료 주문 → 판매가·정산 금액. 조건이 입력되지 않아 계산할 수 없는 값은 null.
export function settlementOf(orders: Amounts[], t: Terms) {
  let gross = 0, ship = 0, net = 0, eachSum = 0, vatSum = 0, cardSale = 0;
  const split = t.cardCrewRate != null;
  for (const o of orders) {
    if (!o.paid || o.total == null) continue;
    const paid = o.unit_price ?? o.total;
    const fee = shipOf(o) ?? 0;
    gross += paid;
    ship += fee;
    net += o.total;
    const card = o.card ?? paid - fee > o.total;
    if (card) cardSale += paid - fee;
    const rate = card ? t.cardCrewRate : t.crewRate;
    if (t.crewCount > 0) eachSum += Math.round(((paid - fee) * Number(rate ?? 0)) / 100 / t.crewCount);
    vatSum += Math.round(o.total / 11); // 판매가 ÷ 11 - 카드 수수료 ÷ 11
  }
  const sale = gross - ship;
  const cardFee = sale - net;
  const each = t.crewRate != null && t.crewCount > 0 ? (split ? eachSum : Math.round((sale * t.crewRate) / 100 / t.crewCount)) : null;
  const crewTotal = each != null ? each * t.crewCount : null;
  // 실제 지급액이 없으면 판매가에서 수수료를 뺀 나머지로 예상
  const expected = crewTotal == null || t.houseRate == null ? null
    : split ? sale - Math.round((sale * (Number(t.crewRate) + Number(t.houseRate))) / 100) // 카드 주문의 크루 몫이 줄어도 공급가는 그대로
    : sale - crewTotal - Math.round((sale * t.houseRate) / 100);
  const vendor = t.payout ?? expected;
  const vat = t.invoice ? vatSum - Math.round(((vendor ?? 0) - (t.deposit ?? 0)) / 11) : split ? vatSum : 0;
  const house = crewTotal != null && vendor != null ? sale - vendor - crewTotal - cardFee - vat : null; // 카드 수수료는 아임모델 부담
  return { gross, ship, sale, cardSale, cardFee, vat, each, crewTotal, vendor, house };
}

// 수량 보너스: 한 방송에서 keyword 상품이 min개 이상(반품·취소·미입금 제외) 팔리면 크루 비율에 add%p. 비율은 관리자가 직접 고치고 여기서는 확인만 한다
export type BonusRule = { vendorId: string; keyword: string; min: number; add: number };
export const CREW_BONUS_KEY = "crew_bonus"; // system_settings: BonusRule[] (거래조건이라 공개 저장소에 적지 않는다)

/** orders = 한 방송의 주문(취소·반품은 이미 빠진 상태), base = 업체의 단독 비율. ok = 지금 저장된 비율이 수량과 맞는지 */
export function bonusCheck(rule: BonusRule, orders: Pick<SheetOrderRow, "product_name" | "option_text" | "quantity" | "paid">[], base: { cash: number; card: number }, saved: { cash: number | null; card: number | null }) {
  let qty = 0, other = 0;
  for (const o of orders) {
    if (!o.paid) continue;
    // shortcut: 상품명·옵션 글자로 찾는다 — 번호로만 적은 주문은 other로 세어 관리자가 확인, 상품 목록에서 고르게 되면 상품 id로 바꿀 것
    if (`${o.product_name ?? ""}${o.option_text ?? ""}`.replace(/\s/g, "").includes(rule.keyword)) qty += o.quantity ?? 0;
    else other += o.quantity ?? 0;
  }
  const reached = qty >= rule.min;
  const cash = base.cash + (reached ? rule.add : 0), card = base.card + (reached ? rule.add : 0);
  return { qty, other, reached, cash, card, ok: saved.cash === cash && saved.card === card };
}

/** 크루가 적은 상품별 1개 공급가 (crew_supply). 관리자가 확인해 vendor_payout에 넣어야 정산에 반영된다 */
export type CrewSupply = { prices: { name: string; price: number }[]; at: string };
const nameKey = (name: string) => name.toLowerCase().replace(/\s+/g, "");

/** 입금완료 상품별 수량과 크루가 적은 공급가. orders = 한 방송의 주문 (취소·반품은 이미 빠진 상태) */
export function supplyItems(orders: Pick<SheetOrderRow, "product_name" | "option_text" | "quantity" | "paid">[], supply: CrewSupply | null | undefined) {
  const items = new Map<string, { name: string; qty: number; price: number | null }>();
  for (const o of orders) {
    if (!o.paid) continue;
    const name = [o.product_name ?? "상품명 없음", o.option_text].filter(Boolean).join(" ");
    const key = nameKey(name);
    const cur = items.get(key) ?? { name, qty: 0, price: supply?.prices.find((p) => nameKey(p.name) === key)?.price ?? null };
    items.set(key, { ...cur, qty: cur.qty + (o.quantity ?? 1) });
  }
  return [...items.values()];
}

/** 공급가 합계. vatExtra = 부가세가 따로 붙는 업체. 공급가가 빠진 상품이 있으면 null */
export function crewSupplyTotal(items: { qty: number; price: number | null }[], vatExtra: boolean): number | null {
  if (!items.length || items.some((i) => i.price == null)) return null;
  const sum = items.reduce((t, i) => t + i.qty * i.price!, 0);
  return vatExtra ? sum + Math.round(sum / 10) : sum;
}

/** 크루 입력 검사: 하나라도 잘못되면 null */
export function parseSupplyPrices(v: unknown): CrewSupply["prices"] | null {
  if (!Array.isArray(v) || !v.length || v.length > 200) return null;
  const out = v.map((p) => ({ name: String(p?.name ?? "").trim(), price: p?.price }));
  return out.every((p) => p.name && p.name.length <= 700 && Number.isInteger(p.price) && p.price >= 0 && p.price <= 100_000_000) ? out : null;
}

/** 방송 공급가에서 쓸 예치금: 공급가와 잔액 중 작은 금액까지만 */
export const depositUse = (on: boolean, payout: number | null, balance: number) => (on ? Math.max(0, Math.min(payout ?? 0, balance)) : 0);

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

// ============================================================
// 앱 주문서(live_form_orders) → 구글폼 주문과 같은 모양으로 변환해 매출·정산 계산을 함께 쓴다
// ============================================================

export type AppOrder = {
  id: string;
  activity_id: string;
  product_name: string;
  option_text: string | null;
  quantity: number;
  phone: string;
  amount: number | null;
  paid_at: string | null;
  paid_method: "cash" | "card" | null;
  shipped_at: string | null;
  canceled_at: string | null;
  created_at: string;
  free_ship?: boolean;
  payment: { status: string; paid_at?: string | null } | null;
};

// 방송날짜는 한국 날짜 — 서버(UTC)에서도 KST로 맞춘다
export const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

/** 배송 가능한 주소인지: 도로명·동 이름 뒤에 번지가 있어야 한다 ("806동503호"처럼 동·호수만 적으면 false) */
export const isFullAddress = (address: string) => /[가-힣](로|길|동|리|가)\s*\S*\d/.test(address);

const linkPaid = (o: AppOrder) => o.payment?.status === "paid";
export const isPaid = (o: AppOrder) => !!o.paid_at || linkPaid(o);

/** 입금완료 알림: 같은 방송에서 10분 안에 이미 입금된 주문이 있으면 다시 보내지 않는다 (연속 입금 처리 때 알림 폭주 방지) */
export function needsShipAlert(orders: AppOrder[], newIds: string[], now = Date.now()) {
  return !orders.some((o) => {
    const at = o.paid_at ?? o.payment?.paid_at;
    return !newIds.includes(o.id) && !o.canceled_at && isPaid(o) && !!at && now - Date.parse(at) < 600_000;
  });
}

/** 반품 = 발송한 뒤 취소된 주문. 매출에서는 빠지고 송장·입금 기록은 남는다 */
export const isReturned = (o: Pick<AppOrder, "canceled_at" | "shipped_at">) => !!o.canceled_at && !!o.shipped_at;

/** 택배비를 부담하는 주문: 같은 방송 + 같은 연락처에서 1건 (입금된 첫 주문, 없으면 첫 주문). 반품된 주문이 냈던 택배비를 남은 묶음 주문에 다시 물리지 않는다. 무료배송(크루 부담)으로 표시한 고객은 없다 */
export function shipBearers(orders: AppOrder[]): Set<string> {
  const first = new Map<string, AppOrder>();
  const free = new Set<string>();
  for (const o of [...orders].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (o.canceled_at && !isReturned(o)) continue;
    const key = `${o.activity_id}|${o.phone}`;
    if (o.free_ship) free.add(key);
    const cur = first.get(key);
    if (!cur || (!isPaid(cur) && !isReturned(cur) && (isPaid(o) || isReturned(o)))) first.set(key, o);
  }
  return new Set([...first].filter(([key]) => !free.has(key)).map(([, o]) => o.id));
}

/** 무료배송 표시를 바꾸면 택배비가 붙거나 빠지는 미입금 주문과 새 금액 (금액을 아직 안 정했으면 null). orders = 그 방송의 전체 주문 */
export function freeShipDiff(orders: AppOrder[], target: Pick<AppOrder, "activity_id" | "phone">, free: boolean) {
  const same = (o: AppOrder) => o.activity_id === target.activity_id && o.phone === target.phone;
  const before = shipBearers(orders);
  const after = shipBearers(orders.map((o) => (same(o) ? { ...o, free_ship: free } : o)));
  return orders.filter((o) => same(o) && !isPaid(o) && !o.canceled_at && before.has(o.id) !== after.has(o.id))
    .map((o) => ({ id: o.id, amount: (o.amount && Math.max(0, o.amount + (after.has(o.id) ? SHIP_FEE : -SHIP_FEE))) || null }));
}

/** 무료배송(크루 부담) 택배: 방송별 상품명, 고객 1명 = 1건. 입금완료 주문만 세고, 이미 발송했으면 반품돼도 택배비는 든 것이라 남긴다 */
export function freeShipItems(orders: AppOrder[]): Map<string, string[]> {
  const parcels = new Map<string, { activity: string; name: string }>();
  for (const o of orders) {
    const key = `${o.activity_id}|${o.phone}`;
    if (!o.free_ship || !(o.shipped_at || (isPaid(o) && !o.canceled_at)) || parcels.has(key)) continue;
    parcels.set(key, { activity: o.activity_id, name: o.product_name.slice(0, 30) });
  }
  const out = new Map<string, string[]>();
  for (const p of parcels.values()) out.set(p.activity, [...(out.get(p.activity) ?? []), p.name]);
  return out;
}

/** 고객 문자의 금액 뒤에 붙는 말. list = 한 고객에게 보낼 주문, all = 그 방송의 전체 주문. 묶음배송으로 택배비가 없으면 빈 문자열 */
export function shipNote(list: AppOrder[], all: AppOrder[]): string {
  const bearers = shipBearers(all);
  if (list.some((o) => bearers.has(o.id))) return ` (택배비 ${SHIP_FEE.toLocaleString("ko-KR")}원 포함)`;
  return all.some((o) => o.free_ship && o.activity_id === list[0]?.activity_id && o.phone === list[0]?.phone) ? " (무료배송)" : "";
}

/** orders에는 한 방송의 주문이 모두 들어 있어야 택배비가 한 번만 빠진다. 고객 정보는 내보내지 않는다 */
export function toSheetRows(orders: (AppOrder & { activity: { crew_label: string; scheduled_at: string; card_fee_rate?: number | null } })[]): (SheetOrderRow & { activity_id: string })[] {
  const bearers = shipBearers(orders);
  return orders.filter((o) => !o.canceled_at).map((o) => {
    const card = linkPaid(o) || o.paid_method === "card";
    const ship = bearers.has(o.id) ? SHIP_FEE : 0;
    const feeRate = o.activity.card_fee_rate; // 있으면 카드 수수료를 택배비 뺀 판매가 기준으로 계산
    return {
      activity_id: o.activity_id,
      submitted_at: o.created_at,
      crew_label: o.activity.crew_label,
      broadcast_date: kstDate(o.activity.scheduled_at),
      product_name: o.product_name,
      quantity_text: String(o.quantity),
      quantity: o.quantity,
      option_text: o.option_text,
      unit_price: o.amount,
      total: o.amount == null ? null
        : card && feeRate != null ? o.amount - ship - Math.round(((o.amount - ship) * Number(feeRate)) / 100)
        : Math.round(o.amount * (card ? CARD_NET_RATE : 1)) - ship,
      card,
      ship,
      paid: isPaid(o),
      shipped: !!o.shipped_at,
    };
  });
}

const itemKey = (o: AppOrder) => `${o.product_name}|${o.option_text ?? ""}`.toLowerCase().replace(/\s+/g, "");

/** 같은 방송에서 같은 상품·옵션에 이미 넣은 금액으로 이 주문 금액(택배비 포함)을 계산. 없으면 null */
export function suggestAmount(order: AppOrder, orders: AppOrder[], bearers: Set<string>): number | null {
  const ship = (o: AppOrder) => (bearers.has(o.id) ? SHIP_FEE : 0);
  for (const o of orders) {
    if (o.id === order.id || o.canceled_at || !o.amount || o.activity_id !== order.activity_id || itemKey(o) !== itemKey(order)) continue;
    const unit = (o.amount - ship(o)) / o.quantity;
    if (unit > 0 && Number.isInteger(unit)) return unit * order.quantity + ship(order);
  }
  return null;
}

export const RETURN_REASONS = { defect: "상품 불량", wrong_item: "오배송", not_as_described: "설명과 다름", change_of_mind: "단순 변심", etc: "기타" } as const;
/** 크루 반품 신청 상태: 주문이 반품·취소되면 처리완료 (신청에 따로 기록하지 않는다) */
export const returnState = (r: { rejected_at: string | null }, o: { canceled_at: string | null }) => (r.rejected_at ? "rejected" : o.canceled_at ? "done" : "requested");

/** 방송 화면에 비쳐도 되도록 성만 남긴 이름 */
export const maskName = (name: string) => `${name.slice(0, 1)}**`;

const CREW_PII_DAYS = 30;
/** 크루에게 보이는 고객 정보: 발송 30일 뒤에는 가린다 (교환·반품 연락 기간만 노출) */
export function crewCustomer(o: { customer_name: string; phone: string; address: string; shipped_at: string | null }, now = Date.now()) {
  if (!o.shipped_at || now - Date.parse(o.shipped_at) < CREW_PII_DAYS * 86400_000) return { name: o.customer_name, phone: o.phone, address: o.address };
  return { name: maskName(o.customer_name), phone: `***-****-${o.phone.slice(-4)}`, address: "발송 30일이 지나 가려졌습니다" };
}

export const SMS_BYTES = 90; // 넘으면 장문 요금 (한글 2바이트, 영문·숫자 1바이트)
export const smsBytes = (s: string) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0);
const cutBytes = (s: string, max: number) => {
  let out = "";
  for (const c of s.replace(/\s+/g, " ")) {
    if (smsBytes(out + c) > max) break;
    out += c;
  }
  return out;
};

/** 입금완료를 누르면 고객에게 가는 문자 (단문) */
export const paidText = (total: number) => `[아임모델 라이브] ${total.toLocaleString("ko-KR")}원 입금이 확인되었습니다. 곧 발송해드릴게요. 감사합니다.`;

/** 운영자 주문 알림: 항상 단문 요금이 되도록 상품명부터 자른다. paused = 이번 문자를 끝으로 잠시 멈춤 */
export function orderAlertText(crew: string, o: { product_name: string; option_text: string | null; quantity: number; customer_name: string; wants_card: boolean }, paused = false) {
  const head = `[라이브주문] ${cutBytes(crew, 20)}\n`;
  const option = o.option_text ? `/${cutBytes(o.option_text, 14)}` : "";
  const tail = `${option} ${o.quantity}개\n${paused ? "※문자 잠시 멈춤" : `${cutBytes(o.customer_name, 12)} ${o.wants_card ? "카드" : "입금"}`}`;
  return head + cutBytes(o.product_name, SMS_BYTES - smsBytes(head + tail)) + tail;
}

// 크루 원천세(사업소득 3.3%) 신고 자료: 방송한 달이 아니라 돈을 지급한 달 기준

/** paid_at = 지급완료로 표시한 시각. net이 0 이하면 보낸 돈은 없지만 환불·차감과 상계한 것이라 지급 예정일에 지급한 것으로 본다 */
export type Payout = { crew_id: string; fee: number; tax: number; net: number; pay_date: string; paid_at: string | null };

/** 그 달에 지급한 크루별 합계. unpaid = 지급 예정일이 됐는데 지급완료 표시가 없는 크루, minus = 정정이 더 커서 신고 금액이 0 이하인 크루 */
export function taxReport(payouts: Payout[], month: string) {
  const byCrew = new Map<string, { fee: number; withheld: number }>();
  const unpaid = new Set<string>();
  for (const p of payouts) {
    if (!p.fee) continue;
    const paidOn = p.paid_at ? kstDate(p.paid_at) : p.net <= 0 ? p.pay_date : null;
    if (!paidOn && p.pay_date.slice(0, 7) <= month) unpaid.add(p.crew_id);
    if (paidOn?.slice(0, 7) !== month) continue;
    const cur = byCrew.get(p.crew_id) ?? { fee: 0, withheld: 0 };
    byCrew.set(p.crew_id, { fee: cur.fee + p.fee, withheld: cur.withheld + p.tax });
  }
  const all = [...byCrew].map(([crew_id, r]) => ({ crew_id, ...r, income: incomeTaxOf(r.fee), local: localTaxOf(r.fee) }));
  return { rows: all.filter((r) => r.fee > 0), minus: all.filter((r) => r.fee <= 0).map((r) => r.crew_id), unpaid: [...unpaid] };
}
