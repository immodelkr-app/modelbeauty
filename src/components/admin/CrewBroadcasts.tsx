"use client";

import { feeOrPayRate } from "@/lib/vendor-settlement";
import { useState, useEffect, useCallback, useMemo } from "react";
import { LOCATIONS, LOCATION_LABEL, LOCATION_NAMES_KEY, isConfirmed, isOrderOf, locationText, overlaps, sameCrew, slotText } from "@/lib/external-activity";
import { SHIP_ENTRY, crewMonth, type Adjustment, type Closing, type MonthInput } from "@/lib/crew-month";
import CrewRates from "@/components/admin/CrewRates";
import { bonusCheck, CREW_RATES_DEFAULT, type BonusRule, defaultRates, depositUse, shipOf, settlementOf, supplyItems, crewSupplyTotal, withholdingOf, type CrewSupply } from "@/lib/live-order-sheet";

const PLATFORM_LABEL: Record<string, string> = {
  youtube: "유튜브",
  naver: "네이버 쇼핑라이브",
  coupang: "쿠팡 라이브",
  grip: "그립",
  modelbeauty: "아임모델 라이브 앱",
  tiktok: "틱톡",
  band: "밴드",
  instagram: "인스타",
  etc: "기타",
};
// 내부 = 아임모델 라이브 앱 채널, 외부 = 그 외 채널 + 구글폼 주문
const SCOPE_LABEL = { all: "외부+내부", external: "외부", internal: "내부" } as const;
type Scope = keyof typeof SCOPE_LABEL;
// 당분간 안 쓰는 채널 — 새로 선택은 막고, 기존 방송에 이미 있으면 그대로 표시
const PAUSED_PLATFORMS = ["naver", "coupang", "grip"];
const isInternalCh =(c: { platform: string }) => c.platform === "modelbeauty";
const GROUP_LABEL = { vendor: "브랜드별", crew: "크루별", channel: "채널별", location: "장소별", slot: "시간대별" } as const;
type GroupKey = keyof typeof GROUP_LABEL;
const STATUS_LABEL: Record<string, string> = { requested: "승인 대기", rejected: "반려", scheduled: "예정", done: "완료", canceled: "취소" };
const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  requested: { bg: "#fff7ed", fg: "#c2410c" },
  rejected: { bg: "#fef2f2", fg: "#dc2626" },
  scheduled: { bg: "#dbeafe", fg: "#1d4ed8" },
  done: { bg: "#dcfce7", fg: "#15803d" },
  canceled: { bg: "#f3f4f6", fg: "#6b7280" },
};

interface Channel {
  platform: string;
  live_stream_id: string | null;
  sales: number | null;
  views: number | null;
  auto_sales: number | null;
  auto_views: number | null;
  auto_ship: { count: number; fee: number } | null;
}
interface Activity {
  id: string;
  source: "registered" | "internal";
  crew_label: string;
  crew_ids: string[];
  vendor_id: string | null;
  vendor_payout?: number | null;
  crew_supply?: CrewSupply | null;
  deposit_used?: number;
  crew_rate?: number | null;
  house_rate?: number | null;
  card_crew_rate?: number | null;
  card_fee_rate?: number | null;
  location_type: string;
  location_detail: string | null;
  scheduled_at: string;
  ended_at: string | null;
  channels: Channel[];
  title: string;
  url: string | null;
  status: string;
  reject_reason?: string | null;
  updated_at?: string;
  requested_at?: string | null;
  cover_image_url?: string | null;
  memo: string | null;
  vendor_notice?: { vendor_id: string } | null; // 업체에 안내한 일정이 있으면 변경·취소 때 문자가 간다
  report_note?: string | null;
  reported_at?: string | null;
  report_checked_at?: string | null;
}
interface SheetOrder {
  activity_id?: string; // 앱 주문서만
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
  card?: boolean;
  ship?: number;
}
interface Crew { id: string; name: string; nickname: string | null; deleted_at: string | null }
interface Vendor { id: string; name: string; is_active: boolean; default_cost_type: string; default_cost_rate: number; issues_tax_invoice: boolean; supply_vat_included: boolean; solo_cash_rate: number | null; solo_card_rate: number | null; can_sms: boolean }
interface Stream { id: string; title: string; scheduled_at: string | null }
type FormChannel = { platform: string; live_stream_id: string; sales: string; views: string };

type Stats = { count: number; total: number; paidTotal: number; unpaid: number; unshipped: number; noPrice: number; shipCount: number; shipFee: number; shipUnknown: number };

const vendorResult = (v?: { sent: number; error?: string }) => `${v?.sent ? "\n업체에 문자를 보냈습니다." : ""}${v?.error ? `\n⚠️ ${v.error}` : ""}`;
const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toDatetimeLocal = (iso: string) => {
  const d = new Date(iso);
  return `${localDate(iso)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const num = (n: number) => n.toLocaleString("ko-KR");

// 앱 라이브와 연결된 채널은 자동값, 나머지는 수기값(미입력=0)
const chSales = (c: Channel) => (c.live_stream_id ? c.auto_sales ?? 0 : c.sales ?? 0);
const chViews = (c: Channel) => (c.live_stream_id ? c.auto_views ?? 0 : c.views ?? 0);
const durationMin = (a: Activity) => (a.ended_at ? Math.round((Date.parse(a.ended_at) - Date.parse(a.scheduled_at)) / 60000) : 0);
const slotOf = (iso: string) => {
  const h = new Date(iso).getHours();
  return h >= 6 && h < 12 ? "오전 (06~12시)" : h >= 12 && h < 18 ? "오후 (12~18시)" : h >= 18 && h < 22 ? "저녁 (18~22시)" : "심야 (22~06시)";
};
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });

function statsOf(orders: SheetOrder[]): Stats {
  const s: Stats = { count: 0, total: 0, paidTotal: 0, unpaid: 0, unshipped: 0, noPrice: 0, shipCount: 0, shipFee: 0, shipUnknown: 0 };
  for (const o of orders) {
    s.count++;
    s.total += o.total ?? 0;
    if (o.total == null) s.noPrice++;
    if (o.paid) s.paidTotal += o.total ?? 0;
    else s.unpaid++;
    if (o.paid && !o.shipped) s.unshipped++;
    // 택배는 입금완료 주문만, 같은 주소지(방송날짜+연락처) 묶음은 택배비가 붙은 첫 주문 1건으로 센다
    if (o.paid && o.total != null) {
      const fee = shipOf(o);
      if (fee == null) s.shipUnknown++;
      else if (fee > 0) { s.shipCount++; s.shipFee += fee; }
    }
  }
  return s;
}

const pct = (n: number) => Number(n.toFixed(2)).toString();

const EMPTY_FORM = {
  crew_label: "", crew_ids: [] as string[], vendor_id: "", vendor_payout: "", use_deposit: true, fee_total: "", crew_rate: "", card_crew_rate: "", card_fee_rate: "", location_type: "studio", location_detail: "",
  scheduled_at: "", ended_at: "", title: "", url: "", status: "scheduled", memo: "",
  channels: [{ platform: "youtube", live_stream_id: "", sales: "", views: "" }] as FormChannel[],
};

// schedule = 크루 방송 관리(일정), sales = 크루 방송 매출. 같은 데이터·계산을 쓰고 보여주는 내용만 다르다
export default function CrewBroadcasts({ view }: { view: "schedule" | "sales" }) {
  const isSales = view === "sales";
  const [activities, setActivities] = useState<Activity[]>([]);
  const [orders, setOrders] = useState<SheetOrder[]>([]);
  const [crews, setCrews] = useState<Crew[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [deposits, setDeposits] = useState<{ crew_id: string; vendor_id: string; amount: number }[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [locationNames, setLocationNames] = useState(LOCATION_LABEL);
  const [rates, setRates] = useState(CREW_RATES_DEFAULT);
  const [bonusRules, setBonusRules] = useState<BonusRule[]>([]);
  const [groupBy, setGroupBy] = useState<GroupKey>("vendor");
  const [scope, setScope] = useState<Scope>("all");
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`);
  const [crewFilter, setCrewFilter] = useState("all");
  const [editing, setEditing] = useState<Activity | "new" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [adjusted, setAdjusted] = useState<{ name: string; broadcasts: MonthInput[]; adjustments: Adjustment[]; closings: Closing[] }[]>([]);

  // 매출 화면의 크루별 지급 내역에 환불·차감을 반영한다. 못 불러오면 차감 전 금액을 그대로 지급하지 않게 알린다
  useEffect(() => {
    if (!isSales) return;
    fetch("/api/admin/crew-adjustments")
      .then((r) => r.json())
      .then((r) => (r.success ? setAdjusted(r.data.crews) : alert(r.error)))
      .catch(() => alert("환불·차감 기록을 불러오지 못했습니다. 지급 금액을 확인하기 전에 새로고침해주세요."));
  }, [isSales]);
  const adjustOf = (name: string) => {
    const c = adjusted.find((x) => x.name === name);
    if (!c || !month) return null;
    const r = crewMonth(c.broadcasts, month, c.adjustments, c.closings);
    return r.entries.length || r.carry || r.closing || r.lines.some((l) => l.late) ? r : null;
  };
  // 방송 정산금 밖에서 더하고 빼는 항목 (정산표와 엑셀에 한 줄씩 보여준다)
  const extrasOf = (r: ReturnType<typeof crewMonth>) => [
    ...(r.carry ? [{ date: "", text: "지난달 이월", amount: r.carry }] : []),
    ...r.lines.filter((l) => l.late).map((l) => ({ date: l.date, text: `${l.label} 지난 정산 정정 (${l.note})`, amount: l.amount - l.tax })),
    ...r.entries.map((e) => ({ date: e.entry_date, text: e.reason, amount: e.amount })),
  ];
  /** 이 방송들에서 크루 정산금으로 돌려받는 무료배송 택배비 (출연 크루 합계) */
  const freeShipOf = (ids: string[]) => -adjusted.flatMap((c) => [...c.closings.flatMap((x) => x.entries), ...c.adjustments]).filter((e) => ids.some((id) => e.id === SHIP_ENTRY + id)).reduce((t, e) => t + e.amount, 0);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/external-activities");
      const result = await res.json();
      if (result.success) {
        setActivities(result.data.activities);
        setOrders(result.data.orders);
        setCrews(result.data.crews);
        setVendors(result.data.vendors);
        setDeposits(result.data.deposits);
        setStreams(result.data.streams);
        setLocationNames(result.data.locationNames);
        setRates(result.data.rates);
        setBonusRules(result.data.bonusRules);
        setLastSyncedAt(result.data.lastSyncedAt);
      } else alert(result.error ?? "불러올 수 없습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // 구글폼 크루 이름 후보: 시트 주문 + 기존 활동에 나온 이름
  const crewLabels = useMemo(
    () => [...new Set([...orders.map((o) => o.crew_label), ...activities.map((a) => a.crew_label)].filter(Boolean))].sort(),
    [orders, activities]
  );

  const inScope = (label: string, date: string | null) =>
    !!date && date.startsWith(month) && (crewFilter === "all" || label === crewFilter);

  const monthOrders = useMemo(() => orders.filter((o) => inScope(o.crew_label, o.broadcast_date)), [orders, month, crewFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const scopedChannels = (a: Activity) => a.channels.filter((c) => scope === "all" || (scope === "internal") === isInternalCh(c));
  const monthActivities = useMemo(
    () =>
      activities
        .filter((a) => inScope(a.crew_label, localDate(a.scheduled_at)))
        .filter((a) => !isSales || (a.status !== "requested" && a.status !== "rejected"))
        // 외부/내부 보기에서는 해당 채널(외부는 구글폼 주문 포함)이 있는 방송만
        .filter((a) => scope === "all" || scopedChannels(a).length > 0 || (scope === "external" && monthOrders.some((o) => isOrderOf(o, a, localDate(a.scheduled_at)))))
        .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)),
    [activities, month, crewFilter, scope] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // 월 선택 버튼: 방송이 있는 달 + 이번 달·다음 달 + 현재 선택한 달
  const monthTabs = [...new Set([...activities.map((a) => localDate(a.scheduled_at).slice(0, 7)), ...[0, 1].map((n) => localDate(new Date(now.getFullYear(), now.getMonth() + n, 1).toISOString()).slice(0, 7)), month])].filter(Boolean).sort();

  const vendorName = (id: string | null) => (id ? vendors.find((v) => v.id === id)?.name ?? "(삭제된 브랜드)" : "(브랜드 미지정)");
  const crewNames = (a: Activity) => a.crew_ids.map((id) => { const c = crews.find((x) => x.id === id); return c ? c.nickname || c.name : "(삭제된 크루)"; }).join(" + ");

  // 활동 ↔ 주문 매칭: 같은 폼 크루 이름 + 같은 방송 날짜
  const ordersOf = (a: Activity) => monthOrders.filter((o) => isOrderOf(o, a, localDate(a.scheduled_at)));

  // 방송 매출 = 채널별(수기/앱 자동) + 구글폼 주문 중 입금완료분
  const metricsOf = (a: Activity) => {
    const form = statsOf(scope === "internal" ? [] : ordersOf(a));
    const chs = scopedChannels(a);
    const ship = chs.reduce((t, c) => ({ count: t.count + (c.auto_ship?.count ?? 0), fee: t.fee + (c.auto_ship?.fee ?? 0) }), { count: form.shipCount, fee: form.shipFee });
    return { form, chs, ship, sales: chs.reduce((t, c) => t + chSales(c), 0) + form.paidTotal, views: chs.reduce((t, c) => t + chViews(c), 0), minutes: durationMin(a) };
  };

  const summary = useMemo(() => {
    const rows = new Map<string, { count: number; minutes: number; sales: number; views: number }>();
    const add = (key: string, sales: number, views: number, minutes: number, count = 1) => {
      const r = rows.get(key) ?? { count: 0, minutes: 0, sales: 0, views: 0 };
      rows.set(key, { count: r.count + count, minutes: r.minutes + minutes, sales: r.sales + sales, views: r.views + views });
    };
    for (const a of monthActivities) {
      if (!isConfirmed(a.status)) continue;
      const m = metricsOf(a);
      if (groupBy === "channel") {
        for (const c of m.chs) add(PLATFORM_LABEL[c.platform] ?? c.platform, chSales(c), chViews(c), m.minutes);
        if (m.form.paidTotal) add("주문서 주문 (채널 미구분)", m.form.paidTotal, 0, 0, 0);
        continue;
      }
      const keys =
        groupBy === "vendor" ? [vendorName(a.vendor_id)]
        : groupBy === "location" ? [locationText(a.location_type, a.location_detail, locationNames)]
        : groupBy === "slot" ? [slotOf(a.scheduled_at)]
        : a.crew_ids.length ? crewNames(a).split(" + ") : [a.crew_label];
      // 공동 방송 매출은 출연 크루 수로 균등 분배 (핸썸한수다 = 5:5). 방송수·시간·조회수는 각자 그대로
      for (const k of keys) add(k, Math.round(m.sales / keys.length), m.views, m.minutes);
    }
    return [...rows.entries()].map(([label, r]) => ({ label, ...r })).sort((x, y) => y.sales - x.sales);
  }, [monthActivities, monthOrders, groupBy, scope, vendors, crews, locationNames]); // eslint-disable-line react-hooks/exhaustive-deps

  const byCrew = useMemo(() => {
    const groups = new Map<string, SheetOrder[]>();
    for (const o of monthOrders) groups.set(o.crew_label || "(크루 미선택)", [...(groups.get(o.crew_label || "(크루 미선택)") ?? []), o]);
    return [...groups.entries()].map(([label, list]) => ({ label, ...statsOf(list) }));
  }, [monthOrders]);

  // 상품별 판매 (구글폼 입금완료 주문, 택배비 제외 판매가)
  const productRows = useMemo(() => {
    const groups = new Map<string, SheetOrder[]>();
    for (const o of monthOrders) {
      if (!o.paid) continue;
      const key = o.product_name?.trim() || "(상품명 없음)";
      groups.set(key, [...(groups.get(key) ?? []), o]);
    }
    return [...groups.entries()]
      .map(([name, list]) => ({
        name, orders: list.length, qty: list.reduce((t, o) => t + (o.quantity ?? 0), 0), noQty: list.filter((o) => o.quantity == null).length,
        sale: settlementOf(list, { crewRate: null, houseRate: null, crewCount: 0, payout: null }).sale,
      }))
      .sort((x, y) => y.sale - x.sale);
  }, [monthOrders]);

  // 월 정산 종합: 방송날짜·구글폼 크루별 (입금완료 주문, 일정과 연결되지 않은 주문도 포함)
  const settleRows = useMemo(() => {
    const groups = new Map<string, SheetOrder[]>();
    for (const o of monthOrders) {
      const key = `${o.broadcast_date}|${o.crew_label || "(크루 미선택)"}`;
      groups.set(key, [...(groups.get(key) ?? []), o]);
    }
    return [...groups.entries()]
      .map(([key, list]) => {
        const [date, label] = key.split("|");
        const acts = activities.filter((a) => isConfirmed(a.status) && sameCrew(a.crew_label, label) &&localDate(a.scheduled_at) === date);
        // 같은 날 같은 크루 방송이 여러 건이면 주문을 나눌 수 없으므로 지급액은 합치고 수수료율은 먼저 입력된 방송 것을 쓴다
        const paid = acts.filter((a) => a.vendor_payout != null).map((a) => a.vendor_payout!);
        const payout = paid.length ? paid.reduce((t, v) => t + v, 0) : null;
        const a = acts.find((x) => x.crew_rate != null) ?? acts[0];
        const deposit = acts.reduce((t, x) => t + (x.deposit_used ?? 0), 0); // 예치금으로 낸 만큼 실제 지출이 줄어 아임모델 수익이 된다
        const feeTotal = a?.crew_rate != null && a.house_rate != null ? Number(a.crew_rate) + Number(a.house_rate) : 0;
        const invoice = !!vendors.find((v) => v.id === a?.vendor_id)?.issues_tax_invoice;
        const s = settlementOf(list, { crewRate: a?.crew_rate ?? null, houseRate: a?.house_rate ?? null, crewCount: a?.crew_ids.length ?? 0, payout, cardCrewRate: a?.card_crew_rate, invoice, deposit });
        // 수량 보너스 확인 (단독 방송, 방송별). 관리자에게만 보인다
        const bonuses = acts.flatMap((x) => {
          const rule = bonusRules.find((b) => b.vendorId === x.vendor_id);
          const v = vendors.find((b) => b.id === x.vendor_id);
          if (!rule || x.crew_ids.length !== 1 || v?.solo_cash_rate == null || v.solo_card_rate == null) return [];
          const saved = { cash: x.crew_rate == null ? null : Number(x.crew_rate), card: x.card_crew_rate == null ? null : Number(x.card_crew_rate) };
          return [{ id: x.id, rule, ...bonusCheck(rule, list.filter((o) => isOrderOf(o, x, date)), { cash: Number(v.solo_cash_rate), card: Number(v.solo_card_rate) }, saved) }];
        });
        return {
          supplyActs: acts.filter((x) => x.crew_supply && x.vendor_payout == null), // 크루가 공급가를 적었고 아직 확인 전
          bonuses, actIds: acts.map((x) => x.id),
          key, date, label, payout, linked: !!a, crewNames: a ? crewNames(a) : "", crewRate: a?.crew_rate ?? null, houseRate: a?.house_rate ?? null, cardCrewRate: a?.card_crew_rate ?? null,
          ...s, deposit, hasVat: invoice || a?.card_crew_rate != null, invoice, house: s.house != null ? s.house + deposit : null,
          tax: withholdingOf(s.each), // 원천세는 1인당
          feeTotal,
        };
      })
      .filter((r) => r.gross > 0)
      .sort((x, y) => x.date.localeCompare(y.date));
  }, [monthOrders, activities, crews, vendors, bonusRules]); // eslint-disable-line react-hooks/exhaustive-deps
  const settleSum = (f: (r: (typeof settleRows)[number]) => number) => settleRows.reduce((t, r) => t + f(r), 0);

  // 브랜드별 매출: 브랜드마다 어느 방송에서 얼마가 났는지 (취소 제외, 매출 높은 브랜드 순)
  const brandRows = useMemo(() => {
    const groups = new Map<string, { a: Activity; m: ReturnType<typeof metricsOf> }[]>();
    for (const a of monthActivities) {
      if (!isConfirmed(a.status)) continue;
      const name = vendorName(a.vendor_id);
      groups.set(name, [...(groups.get(name) ?? []), { a, m: metricsOf(a) }]);
    }
    return [...groups.entries()]
      .map(([name, rows]) => ({ name, rows, sales: rows.reduce((t, r) => t + r.m.sales, 0), views: rows.reduce((t, r) => t + r.m.views, 0) }))
      .sort((x, y) => y.sales - x.sales);
  }, [monthActivities, monthOrders, scope, vendors]); // eslint-disable-line react-hooks/exhaustive-deps
  const brandTotal = brandRows.reduce((t, b) => t + b.sales, 0);

  // 업체별 공급가: 등록된 확정 방송 기준. 방송이 지났는데 공급가가 없으면 미입력
  const supplyRows = useMemo(() => {
    const groups = new Map<string, { name: string; count: number; payout: number; deposit: number; missing: number }>();
    for (const a of activities) {
      if (a.source !== "registered" || !isConfirmed(a.status) || !inScope(a.crew_label, localDate(a.scheduled_at))) continue;
      if (a.vendor_payout == null && Date.parse(a.scheduled_at) > now.getTime()) continue; // 아직 안 한 방송
      const g = groups.get(a.vendor_id ?? "") ?? { name: vendorName(a.vendor_id), count: 0, payout: 0, deposit: 0, missing: 0 };
      groups.set(a.vendor_id ?? "", { ...g, count: g.count + 1, payout: g.payout + (a.vendor_payout ?? 0), deposit: g.deposit + (a.deposit_used ?? 0), missing: g.missing + (a.vendor_payout == null ? 1 : 0) });
    }
    return [...groups.values()].sort((x, y) => y.payout - x.payout);
  }, [activities, vendors, month, crewFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const supplyTotal = supplyRows.reduce((t, r) => ({ count: t.count + r.count, payout: t.payout + r.payout, deposit: t.deposit + r.deposit, missing: t.missing + r.missing }), { count: 0, payout: 0, deposit: 0, missing: 0 });

  // 크루별 지급 내역: 정산 종합의 1인당 금액을 크루별로 모음 (each가 null이면 수수료율 미입력)
  const crewPay = useMemo(() => {
    const groups = new Map<string, (typeof settleRows)[number][]>();
    for (const r of settleRows) for (const n of r.crewNames ? r.crewNames.split(" + ") : []) groups.set(n, [...(groups.get(n) ?? []), r]);
    return [...groups.entries()]
      .map(([name, rows]) => ({ name, rows, total: rows.reduce((t, r) => t + (r.each ?? 0), 0), tax: rows.reduce((t, r) => t + r.tax, 0), missing: rows.filter((r) => r.each == null).length }))
      .sort((x, y) => y.total - x.total);
  }, [settleRows]);
  // 크루 1인당 수수료율 (판매가의 %). 카드 비율이 따로 없는 방송은 card = null
  const eachRate = (r: (typeof settleRows)[number]) => {
    const per = (rate: number | string | null) => (r.each != null && rate != null ? Number(pct(Number(rate) / r.crewNames.split(" + ").length)) : null);
    return { cash: per(r.crewRate), card: per(r.cardCrewRate) };
  };
  const eachRateText = (r: (typeof settleRows)[number]) => {
    const { cash, card } = eachRate(r);
    return cash == null ? "-" : card == null ? `${cash}%` : `이체 ${cash}% · 카드 ${card}%`;
  };
  // 크루별 원천징수 (수수료율이 입력된 방송). 신고용이라 본명을 함께 보여준다
  const taxRows = crewPay
    .map((c) => {
      const rows = c.rows.filter((r) => r.each != null);
      return { name: c.name, realName: crews.find((x) => (x.nickname || x.name) === c.name)?.name ?? "", count: rows.length, fee: rows.reduce((t, r) => t + r.each!, 0), tax: c.tax };
    })
    .filter((r) => r.count > 0);
  const taxSum = taxRows.reduce((t, r) => ({ fee: t.fee + r.fee, tax: t.tax + r.tax }), { fee: 0, tax: 0 });
  const showPay = groupBy === "crew" && scope !== "internal";

  // 월 택배 종합: 방송날짜·크루별. 구글폼은 일정과 연결되지 않은 주문도 포함, 앱 방송은 결제완료 주문 기준
  const shipRows = useMemo(() => {
    const groups = new Map<string, SheetOrder[]>();
    for (const o of monthOrders) {
      const key = `${o.broadcast_date}|${o.crew_label || "(크루 미선택)"}`;
      groups.set(key, [...(groups.get(key) ?? []), o]);
    }
    const form = [...groups.entries()].map(([key, list]) => {
      const s = statsOf(list);
      const [date, label] = key.split("|");
      return { key, date, label, source: "주문서", count: s.shipCount, fee: s.shipFee, unknown: s.shipUnknown };
    });
    const app = activities
      .filter((a) => inScope(a.crew_label, localDate(a.scheduled_at)))
      .flatMap((a) => a.channels.filter((c) => c.auto_ship).map((c) => ({ key: `${a.id}|${c.live_stream_id}`, date: localDate(a.scheduled_at), label: a.title, source: "앱", count: c.auto_ship!.count, fee: c.auto_ship!.fee, unknown: 0 })));
    return [...form, ...app].filter((r) => r.count || r.unknown).sort((x, y) => x.date.localeCompare(y.date));
  }, [monthOrders, activities, month, crewFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const shipTotal = shipRows.reduce((t, r) => ({ count: t.count + r.count, fee: t.fee + r.fee, unknown: t.unknown + r.unknown }), { count: 0, fee: 0, unknown: 0 });

  // 일정이 등록되지 않은 날짜의 주문 (일정 누락 확인용)
  const unmatchedCount = useMemo(() => {
    const keys = new Set(activities.map((a) => `${a.crew_label}|${localDate(a.scheduled_at)}`));
    return monthOrders.filter((o) => !keys.has(`${o.crew_label}|${o.broadcast_date}`)).length;
  }, [activities, monthOrders]);

  // 총 수수료율 기본값: 업체 관리의 수수료율, 없으면(고정 공급가·미입력) 같은 브랜드의 최근 방송 값
  const defaultTotal = (vendorId: string) => {
    const v = vendors.find((x) => x.id === vendorId);
    if (v?.default_cost_type === "rate" && Number(v.default_cost_rate) > 0) return pct(feeOrPayRate(v.default_cost_rate));
    const prev = vendorId ? activities.filter((x) => x.vendor_id === vendorId && x.crew_rate != null && x.house_rate != null).sort((x, y) => y.scheduled_at.localeCompare(x.scheduled_at))[0] : undefined;
    return prev ? pct(Number(prev.crew_rate) + Number(prev.house_rate)) : "";
  };
  // 비율 기본값: 업체(계산서 발급 여부)·출연 인원·방송일로 정한다
  const rateDefaults = (f: Pick<typeof EMPTY_FORM, "vendor_id" | "crew_ids" | "scheduled_at" | "fee_total">) => {
    const v = vendors.find((x) => x.id === f.vendor_id);
    const r = f.vendor_id && f.fee_total
      ? defaultRates(rates, { date: f.scheduled_at.slice(0, 10), crewCount: f.crew_ids.length, invoice: !!v?.issues_tax_invoice && !v.supply_vat_included, feeTotal: Number(f.fee_total), soloCash: v?.solo_cash_rate, soloCard: v?.solo_card_rate })
      : { crew: null, card: null, cardFee: null };
    return { crew_rate: r.crew?.toString() ?? "", card_crew_rate: r.card?.toString() ?? "", card_fee_rate: r.cardFee?.toString() ?? "" };
  };
  const withRates = (f: typeof EMPTY_FORM) => ({ ...f, ...rateDefaults(f) });
  // 방송일이 적용 시작일을 넘나들면 카드 비율도 다시 채운다 (직접 고친 값은 그대로)
  const withDate = (f: typeof EMPTY_FORM, scheduled_at: string) => {
    const next = { ...f, scheduled_at };
    if (f.card_crew_rate !== rateDefaults(f).card_crew_rate) return next;
    const { card_crew_rate, card_fee_rate } = rateDefaults(next);
    return { ...next, card_crew_rate, card_fee_rate };
  };
  const termsOf = (a: Activity) => {
    const total = a.crew_rate != null && a.house_rate != null ? Number(a.crew_rate) + Number(a.house_rate) : 0;
    const fee_total = total > 0 ? pct(total) : defaultTotal(a.vendor_id ?? "");
    const base = rateDefaults({ vendor_id: a.vendor_id ?? "", crew_ids: a.crew_ids ?? [], scheduled_at: toDatetimeLocal(a.scheduled_at), fee_total });
    return {
      fee_total,
      crew_rate: total > 0 ? String(Number(a.crew_rate)) : base.crew_rate,
      ...(a.card_crew_rate != null ? { card_crew_rate: String(Number(a.card_crew_rate)), card_fee_rate: String(Number(a.card_fee_rate)) } : { card_crew_rate: base.card_crew_rate, card_fee_rate: base.card_fee_rate }),
    };
  };

  const openForm = (a: Activity | "new") => {
    setEditing(a);
    setForm(
      a === "new"
        ? { ...EMPTY_FORM, crew_label: crewFilter !== "all" ? crewFilter : "" }
        : {
            crew_label: a.crew_label, crew_ids: a.crew_ids ?? [], vendor_id: a.vendor_id ?? "", vendor_payout: a.vendor_payout?.toString() ?? "",
            use_deposit: a.vendor_payout == null || !!a.deposit_used, // 공급가를 이미 넣은 지난 방송에는 저절로 체크하지 않는다
            ...termsOf(a), location_type: a.location_type, location_detail: a.location_detail ?? "",
            scheduled_at: toDatetimeLocal(a.scheduled_at), ended_at: a.ended_at ? toDatetimeLocal(a.ended_at) : "",
            title: a.title, url: a.url ?? "", status: a.status, memo: a.memo ?? "",
            channels: a.channels.map((c) => ({ platform: c.platform, live_stream_id: c.live_stream_id ?? "", sales: c.sales?.toString() ?? "", views: c.views?.toString() ?? "" })),
          }
    );
  };

  // 예치금은 그 크루의 단독 방송에서만 쓴다. 이미 쓴 방송은 다시 저장해도 사용액이 저절로 늘지 않는다
  const formDeposit = () => {
    if (!editing || !form.vendor_id || form.crew_ids.length !== 1 || form.status === "canceled") return { balance: 0, used: 0, payout: 0 };
    const a = editing === "new" ? null : editing;
    const before = a && a.status !== "canceled" && a.status !== "rejected" && a.vendor_id === form.vendor_id && a.crew_ids[0] === form.crew_ids[0] ? a.deposit_used ?? 0 : 0;
    const balance = before || (deposits.find((d) => d.vendor_id === form.vendor_id && d.crew_id === form.crew_ids[0])?.amount ?? 0);
    const payout = Number(form.vendor_payout.replace(/[,\s]/g, "")) || 0;
    return { balance, payout, used: depositUse(form.use_deposit, payout, balance) };
  };
  const dep = formDeposit();

  // 크루가 적은 공급가: 지금 입금완료 수량으로 계산한다 (반품·취소하면 줄어든다)
  const crewSupply = editing && editing !== "new" && editing.crew_supply ? supplyItems(orders.filter((o) => isOrderOf(o, editing, localDate(editing.scheduled_at))), editing.crew_supply) : null;
  const supplyVendor = vendors.find((v) => v.id === form.vendor_id);
  const supplyVat = !!supplyVendor?.issues_tax_invoice && !supplyVendor.supply_vat_included;
  const supplySum = crewSupply && crewSupplyTotal(crewSupply, supplyVat);

  // 승인 대기: 월·크루 필터와 무관하게 전부 보여준다
  const confirmedOverlap = (slot: { scheduled_at: string; ended_at: string | null }, id: string) =>
    activities.find((x) => x.source === "registered" && x.id !== id && isConfirmed(x.status) && overlaps(x, slot));
  const requests = activities.filter((a) => a.status === "requested").sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const [reviewing, setReviewing] = useState<string | null>(null);
  const handleReview = async (a: Activity, approve: boolean) => {
    let reason = "";
    if (approve) {
      const v = vendors.find((x) => x.id === a.vendor_id);
      const sms = !v ? "" : v.can_sms ? `\n${v.name} 담당자에게 일정 문자가 갑니다.` : `\n⚠️ ${v.name} 담당자 휴대폰 번호가 없어 업체 문자는 가지 않습니다.`;
      if (!confirm(`${a.crew_label} · ${slotText(a)}\n"${a.title}" 방송을 승인할까요?${a.channels.some((c) => c.platform === "modelbeauty") ? "\n승인하면 앱 라이브도 자동으로 만들어집니다." : ""}${sms}`)) return;
    } else {
      reason = prompt(`"${a.title}" 신청을 반려합니다. 크루에게 보낼 사유를 적어주세요.`)?.trim() ?? "";
      if (!reason) return;
    }
    setReviewing(a.id);
    try {
      const res = await fetch(`/api/admin/external-activities/${a.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve, reason, updated_at: a.updated_at }),
      });
      const result = await res.json();
      if (!result.success) alert(result.error ?? "처리에 실패했습니다.");
      else alert(`${approve ? "승인" : "반려"}했습니다. 앱 알림 ${result.data.sent}/${result.data.total}명${result.data.sent < result.data.total ? "\n알림을 받지 못한 크루에게는 직접 알려주세요." : ""}${result.data.live === "ready" ? "\n앱 라이브가 준비되었습니다." : result.data.live === "failed" ? "\n⚠️ 앱 라이브를 만들지 못했습니다. 라이브 관리에서 직접 만들어주세요." : ""}${vendorResult(result.data.vendor)}`);
      fetchAll();
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setReviewing(null);
    }
  };

  const handleRenameLocation = async () => {
    const key = form.location_type;
    const name = prompt(`"${locationNames[key]}"의 새 이름을 적어주세요. (50자 이내)\n지난 방송과 크루 화면에도 새 이름으로 표시됩니다.`, locationNames[key])?.trim();
    if (!name || name === locationNames[key]) return;
    if (name.length > 50) return alert("장소 이름은 50자 이내로 입력해주세요.");
    if (LOCATIONS.some((l) => l !== key && locationNames[l] === name)) return alert("이미 있는 장소 이름입니다.");
    const value = { ...locationNames, [key]: name };
    try {
      const res = await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: LOCATION_NAMES_KEY, value }) });
      const result = await res.json();
      if (result.success) setLocationNames(value);
      else alert(result.error ?? "이름을 바꾸지 못했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    if (form.fee_total && !form.crew_rate) return alert("크루 수수료율을 입력해주세요.");
    if (Number(form.crew_rate) > Number(form.fee_total)) return alert("크루 수수료율은 총 수수료율보다 클 수 없습니다.");
    // 관리자는 겹쳐도 저장할 수 있되 알고 저장하도록 확인만 받는다
    if (form.status === "scheduled" && form.scheduled_at) {
      const slot = { scheduled_at: new Date(form.scheduled_at).toISOString(), ended_at: form.ended_at ? new Date(form.ended_at).toISOString() : null };
      const hit = confirmedOverlap(slot, editing === "new" ? "" : editing.id);
      if (hit && !confirm(`${slotText(hit)}에 확정된 방송(${hit.crew_label})과 시간이 겹칩니다. 그래도 저장할까요?`)) return;
    }
    const crewRate = form.fee_total ? Number(form.crew_rate) : null;
    setSaving(true);
    try {
      const isNew = editing === "new";
      const res = await fetch(isNew ? "/api/admin/external-activities" : `/api/admin/external-activities/${editing.id}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          deposit_used: dep.used,
          crew_rate: crewRate,
          house_rate: crewRate == null ? null : Number((Number(form.fee_total) - crewRate).toFixed(4)),
          scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : "",
          ended_at: form.ended_at ? new Date(form.ended_at).toISOString() : null,
        }),
      });
      const result = await res.json();
      if (result.success) {
        setEditing(null);
        fetchAll();
        const note = vendorResult(result.data?.vendor);
        if (note) alert(`저장했습니다.${note}`);
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  // 크루가 기재한 결과는 관리자가 "확인"을 누를 때까지 표시
  const isUnchecked = (a: Activity) => !!a.reported_at && !a.report_checked_at;
  // 방송 시각이 지났는데 크루 기재가 없는 예정 방송
  const isAwaitingReport = (a: Activity) =>
    a.source !== "internal" && a.status === "scheduled" && !a.reported_at && Date.parse(a.scheduled_at) <= Date.now();
  const isUpcoming = (a: Activity) => a.source !== "internal" && a.status === "scheduled" && Date.parse(a.scheduled_at) > Date.now();
  const [reminding, setReminding] = useState<string | null>(null);
  const handleRemind = async (a: Activity, via: string) => {
    const label = { push: "앱 알림", kakao: "카카오톡", sms: "문자", vendor: "문자" }[via];
    if (!label || !confirm(via === "vendor" ? `${vendorName(a.vendor_id)} 담당자에게 방송 일정 문자를 보낼까요?` : `출연 크루에게 ${label}로 ${isUpcoming(a) ? "방송 일정을 안내할까요" : "방송 결과 기재를 요청할까요"}?`)) return;
    setReminding(a.id);
    try {
      const res = await fetch(`/api/admin/external-activities/${a.id}/remind`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ via }),
      });
      const result = await res.json();
      if (!result.success) alert(result.error ?? "발송에 실패했습니다.");
      else if (result.data.sent === 0)
        alert(via === "push" ? "받은 크루가 없습니다. (앱 미설치 또는 크루 계정 미연결)" : via === "kakao" ? "받은 크루가 없습니다. (카카오 채널 친구가 아니면 도착하지 않아요 — 문자를 이용하세요)" : "발송된 문자가 없습니다. 크루 연락처를 확인해주세요.");
      else if (via === "vendor") {
        alert("업체에 문자를 보냈습니다.");
        fetchAll();
      } else alert(`${label} 발송 완료 (${result.data.sent}/${result.data.total}명)`);
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setReminding(null);
    }
  };
  const handleCheck = async (a: Activity) => {
    try {
      const res = await fetch(`/api/admin/external-activities/${a.id}/check`, { method: "POST" });
      const result = await res.json();
      if (result.success) setActivities((list) => list.map((x) => (x.id === a.id ? { ...x, report_checked_at: new Date().toISOString() } : x)));
      else alert(result.error ?? "확인 처리에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  const handleDelete = async (a: Activity) => {
    if (!confirm(`"${a.title}" 활동을 삭제하시겠습니까?${a.vendor_notice && Date.parse(a.scheduled_at) > Date.now() ? "\n업체에 취소 문자가 갑니다." : ""}`)) return;
    try {
      const res = await fetch(`/api/admin/external-activities/${a.id}`, { method: "DELETE" });
      const result = await res.json();
      if (result.success) {
        fetchAll();
        const note = vendorResult(result.data?.vendor);
        if (note) alert(`삭제했습니다.${note}`);
      } else alert(result.error ?? "삭제에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  // 크루 공유용 엑셀 — 고객 개인정보는 애초에 동기화되지 않으므로 포함될 수 없음
  const handleExcel = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const actRows = monthActivities.map((a) => {
      const m = metricsOf(a);
      const s = m.form;
      return {
        "방송일시": new Date(a.scheduled_at).toLocaleString("ko-KR"),
        "종료": a.ended_at ? fmtTime(a.ended_at) : "",
        "방송시간(분)": m.minutes || "",
        "시간대": slotOf(a.scheduled_at),
        "구분": a.source === "internal" ? "내부(앱 라이브)" : "등록 방송",
        "크루": a.crew_label,
        "출연크루": crewNames(a),
        "브랜드": vendorName(a.vendor_id),
        "장소": locationText(a.location_type, a.location_detail, locationNames),
        "채널": m.chs.map((c) => PLATFORM_LABEL[c.platform] ?? c.platform).join(", "),
        "총매출": m.sales,
        "조회수": m.views,
        "제목": a.title,
        "링크": a.url ?? "",
        "상태": STATUS_LABEL[a.status] ?? a.status,
        "주문수": s.count,
        "주문합계": s.total,
        "입금완료금액": s.paidTotal,
        "미입금건": s.unpaid,
        "발송대기건": s.unshipped,
        "택배건수": m.ship.count,
        "택배비": m.ship.fee,
        "메모": a.memo ?? "",
        "특이사항": a.report_note ?? "",
        "크루기재": a.reported_at ? new Date(a.reported_at).toLocaleString("ko-KR") : "",
      };
    });
    const crewRows = byCrew.map((c) => ({ "크루": c.label, "주문수": c.count, "주문합계": c.total, "입금완료금액": c.paidTotal, "미입금건": c.unpaid, "발송대기건": c.unshipped, "단가미입력건": c.noPrice }));
    const orderRows = monthOrders.map((o) => ({
      "접수일시": o.submitted_at ? new Date(o.submitted_at).toLocaleString("ko-KR") : "",
      "크루": o.crew_label,
      "방송날짜": o.broadcast_date ?? "",
      "상품명": o.product_name ?? "",
      "수량": o.quantity_text ?? "",
      "옵션": o.option_text ?? "",
      "단가": o.unit_price ?? "",
      "합계": o.total ?? "",
      "입금확인": o.paid ? "O" : "",
      "발송": o.shipped ? "O" : "",
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(actRows), "방송목록");
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(summary.map((r) => ({ [GROUP_LABEL[groupBy]]: r.label, "방송수": r.count, "방송시간(분)": r.minutes, "매출": r.sales, "조회수": r.views, "시간당매출": r.minutes ? Math.round((r.sales / r.minutes) * 60) : "" }))),
      `집계_${GROUP_LABEL[groupBy]}`
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(crewRows), "크루별집계");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settleRows.map((r) => ({
      "방송날짜": r.date, "방송": r.label, "입금총액": r.gross, "총판매가": r.sale,
      "크루매출": r.feeTotal > 0 ? Math.round((r.sale * r.feeTotal) / 100) : "", "업체공급가": r.vendor ?? "", "공급가구분": r.payout != null ? "입력" : r.vendor != null ? "예상" : "", "예치금사용": r.deposit,
      "크루 수수료지급": r.crewTotal ?? "", "이체 판매가": r.sale - r.cardSale, "카드 판매가": r.cardSale, "크루수수료율(판매가의 %)": r.crewRate != null ? Number(r.crewRate) : "", "1인당": r.each ?? "",
      "카드 크루수수료율(판매가의 %)": r.cardCrewRate != null ? Number(r.cardCrewRate) : "", "아임모델 수익": r.house ?? "", "카드수수료": r.cardFee, "부가세(예상)": r.hasVat ? r.vat : "", "택배비": r.ship, "무료배송 택배비(크루 차감)": freeShipOf(r.actIds),
    }))), "정산종합");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([...supplyRows, { name: "합계", ...supplyTotal }].map((r) => ({
      "업체": r.name, "방송수": r.count, "공급가합계": r.payout, "예치금사용": r.deposit, "실제보낸금액": r.payout - r.deposit, "공급가미입력": r.missing,
    }))), "업체별공급가");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(brandRows.flatMap((b) => b.rows.map(({ a, m }) => ({
      "브랜드": b.name, "방송날짜": localDate(a.scheduled_at), "방송": a.title, "크루": a.crew_label, "채널매출": m.sales - m.form.paidTotal, "주문서매출": m.form.paidTotal, "총매출": m.sales, "조회수": m.views,
    })))), "브랜드별매출");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(crewPay.flatMap((c) => c.rows.map((r) => ({
      "크루": c.name, "방송날짜": r.date, "방송": r.label, "총판매가": r.sale, "크루매출": r.feeTotal > 0 ? Math.round((r.sale * r.feeTotal) / 100) : "", "크루수수료율(판매가의 %)": eachRate(r).cash ?? "", "카드 크루수수료율(판매가의 %)": eachRate(r).card ?? "", "세전정산금": r.each ?? "", "원천세(3.3%)": r.tax, "실지급액": r.each != null ? r.each - r.tax : "",
    })).concat(((r) => (r ? [...extrasOf(r), { date: "", text: r.closing ? "마감 금액" : "최종 지급 예정", amount: r.net }] : []))(adjustOf(c.name)).map((x) => ({
      "크루": c.name, "방송날짜": x.date, "방송": x.text, "총판매가": "", "크루매출": "", "크루수수료율(판매가의 %)": "", "카드 크루수수료율(판매가의 %)": "", "세전정산금": "", "원천세(3.3%)": "", "실지급액": x.amount,
    } as never))))), "크루별지급");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(taxRows.map((r) => ({
      "크루": r.name, "이름": r.realName, "대상방송": r.count, "대상금액(세전)": r.fee, "원천세(3.3%)": r.tax, "실지급액": r.fee - r.tax,
    }))), "크루별원천징수");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
      ...shipRows.map((r) => ({ "방송날짜": r.date, "방송": r.label, "구분": r.source, "택배건수": r.count, "택배비": r.fee })),
      { "방송날짜": "합계", "방송": "", "구분": "", "택배건수": shipTotal.count, "택배비": shipTotal.fee },
    ]), "택배종합");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(orderRows), "주문내역");
    XLSX.writeFile(wb, `크루방송_${crewFilter === "all" ? "전체" : crewFilter}_${month}.xlsx`);
  };

  const set = (k: Exclude<keyof typeof EMPTY_FORM, "crew_ids" | "channels" | "use_deposit">) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const setChannel = (platform: string, patch: Partial<FormChannel>) =>
    setForm((f) => ({ ...f, channels: f.channels.map((c) => (c.platform === platform ? { ...c, ...patch } : c)) }));
  const toggleChannel = (platform: string, on: boolean) =>
    setForm((f) => ({ ...f, channels: on ? [...f.channels, { platform, live_stream_id: "", sales: "", views: "" }] : f.channels.filter((c) => c.platform !== platform) }));

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">
          {isSales ? "크루 방송 매출" : "크루 방송 관리"}{" "}
          <span style={{ fontSize: "0.9rem", fontWeight: 500, color: "#9ca3af" }}>({monthActivities.length}건)</span>
        </h1>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <input type="month" className="admin-input" style={{ width: "auto" }} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="조회 월" />
          <select className="admin-select" style={{ width: "auto" }} value={crewFilter} onChange={(e) => setCrewFilter(e.target.value)} aria-label="크루 필터">
            <option value="all">전체 크루</option>
            {crewLabels.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <button className="admin-btn admin-btn-secondary admin-btn-sm" onClick={handleExcel} disabled={loading}>📥 엑셀 다운로드</button>
          {!isSales && <button className="admin-btn admin-btn-primary admin-btn-sm" onClick={() => openForm("new")}>+ 방송 등록</button>}
        </div>
      </div>

      <p style={{ margin: "0 0 1rem", fontSize: "0.8rem", color: "#6b7280" }}>
        주문 링크로 받은 주문은 바로 반영됩니다.
        {lastSyncedAt && <> 지난 구글폼 주문(12/23 방송까지)은 시트에서 10분마다 반영 · 마지막 <b>{new Date(lastSyncedAt).toLocaleString("ko-KR")}</b></>}
        {unmatchedCount > 0 && <span style={{ color: "#b45309" }}> · 일정이 등록되지 않은 방송날짜의 주문 {unmatchedCount}건</span>}
        {activities.some(isUnchecked) && <span style={{ color: "#db2777", fontWeight: 700 }}> · 확인 안 한 크루 기재 {activities.filter(isUnchecked).length}건</span>}
      </p>

      {!isSales && requests.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem", border: "2px solid #fdba74" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🙋 승인 대기 {requests.length}건</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>방송시간</th><th>신청 시각</th><th>크루</th><th>브랜드·장소</th><th>채널</th><th>제목</th><th>겹침</th><th>관리</th></tr>
              </thead>
              <tbody>
                {requests.map((a) => {
                  const hit = confirmedOverlap(a, a.id);
                  const rivals = requests.filter((x) => x.id !== a.id && overlaps(x, a));
                  const rank = 1 + rivals.filter((x) => x.requested_at && a.requested_at && Date.parse(x.requested_at) < Date.parse(a.requested_at)).length;
                  return (
                    <tr key={a.id}>
                      <td style={{ whiteSpace: "nowrap", fontWeight: 700 }}>{slotText(a)}</td>
                      <td style={{ whiteSpace: "nowrap", fontSize: "0.8rem" }}>
                        {a.requested_at ? new Date(a.requested_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) : "-"}
                        {rivals.length > 0 && a.requested_at && (
                          <div style={{ fontWeight: 700, color: rank === 1 ? "#15803d" : "#6b7280" }}>{rank === 1 ? "가장 먼저 신청" : `${rank}번째 신청`}</div>
                        )}
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>{a.crew_label}<div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{crewNames(a)}</div></td>
                      <td style={{ whiteSpace: "nowrap" }}>{vendorName(a.vendor_id)}<div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{locationText(a.location_type, a.location_detail, locationNames)}</div></td>
                      <td style={{ fontSize: "0.78rem" }}>{a.channels.map((c) => <div key={c.platform} style={{ whiteSpace: "nowrap" }}>{PLATFORM_LABEL[c.platform] ?? c.platform}</div>)}</td>
                      <td>{a.title}{a.memo && <div style={{ fontSize: "0.72rem", color: "#6b7280", whiteSpace: "pre-wrap" }}>{a.memo}</div>}{a.cover_image_url && <a href={a.cover_image_url} target="_blank" rel="noreferrer" style={{ display: "block", fontSize: "0.72rem", color: "#2563eb" }}>커버 사진 보기</a>}</td>
                      <td style={{ fontSize: "0.78rem" }}>
                        {hit && <div style={{ color: "#dc2626", fontWeight: 700 }}>확정 방송과 겹침: {hit.crew_label} {slotText(hit)}</div>}
                        {rivals.map((x) => <div key={x.id} style={{ color: "#c2410c" }}>다른 신청과 겹침: {x.crew_label} {slotText(x)}</div>)}
                        {!hit && rivals.length === 0 && <span style={{ color: "#15803d" }}>없음</span>}
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button onClick={() => handleReview(a, true)} disabled={!!hit || reviewing === a.id} className="admin-btn admin-btn-primary admin-btn-sm">승인</button>
                          <button onClick={() => handleReview(a, false)} disabled={reviewing === a.id} className="admin-btn admin-btn-sm" style={{ borderColor: "#ef4444", color: "#ef4444", backgroundColor: "#fef2f2" }}>반려</button>
                          <button onClick={() => openForm(a)} className="admin-btn admin-btn-secondary admin-btn-sm">수정</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div role="group" aria-label="월 선택" style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        {monthTabs.map((k) => (
          <button key={k} onClick={() => setMonth(k)} className={`admin-btn admin-btn-sm ${month === k ? "admin-btn-primary" : "admin-btn-secondary"}`} aria-pressed={month === k}>
            {k.startsWith(String(now.getFullYear())) ? "" : `${k.slice(0, 4)}년 `}{Number(k.slice(5))}월
          </button>
        ))}
      </div>

      {isSales && (<>
      {!loading && <CrewRates key={JSON.stringify(rates)} rates={rates} onSaved={setRates} />}
      {(settleRows.length > 0 || shipRows.length > 0) && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", marginBottom: "1rem" }}>
          {[
            { label: "업체공급가", value: won(settleSum((r) => r.vendor ?? 0)), note: settleRows.some((r) => r.vendor != null && r.payout == null) ? "예상액 포함 · 공급가 입력 필요" : "" },
            { label: "크루 수수료지급", value: won(settleSum((r) => r.crewTotal ?? 0)), note: taxSum.tax ? `원천세 ${won(taxSum.tax)} 포함` : "" },
            { label: "아임모델 수익", value: won(settleSum((r) => r.house ?? 0)), note: settleSum((r) => r.vat) ? `카드 수수료, 예상 부가세 ${won(settleSum((r) => r.vat))} 뺀 금액` : "카드 수수료 뺀 금액" },
            { label: "택배", value: won(shipTotal.fee), note: `${num(shipTotal.count)}건` },
          ].map((t) => (
            <div key={t.label} className="admin-card" style={{ padding: "0.9rem 1rem" }}>
              <div style={{ fontSize: "0.82rem", color: "#6b7280", fontWeight: 600 }}>{Number(month.slice(5))}월 {t.label}</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, color: t.label === "아임모델 수익" ? "#15803d" : "#111827" }}>{t.value}</div>
              {t.note && <div style={{ fontSize: "0.74rem", color: "#6b7280" }}>{t.note}</div>}
            </div>
          ))}
        </div>
      )}
      {settleRows.some((r) => r.house == null) && (
        <p style={{ margin: "0 0 1rem", fontSize: "0.8rem", color: "#b45309" }}>수수료율이 입력되지 않은 방송 {settleRows.filter((r) => r.house == null).length}건은 위 합계에 다 반영되지 않았습니다. 아래 방송별 매출의 수정 버튼에서 입력해주세요.</p>
      )}

      {settleRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>💰 {Number(month.slice(5))}월 주문서 정산 종합</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>방송날짜</th><th>방송</th><th>입금 총액</th><th>총 판매가</th><th>크루매출</th><th>업체공급가</th><th>크루 수수료지급</th><th>아임모델 수익</th><th>택배비</th></tr>
              </thead>
              <tbody>
                {settleRows.map((r) => (
                  <tr key={r.key} style={{ whiteSpace: "nowrap" }}>
                    <td>{r.date}</td>
                    <td style={{ fontWeight: 700 }}>{r.label}</td>
                    <td>{won(r.gross)}</td>
                    <td style={{ fontWeight: 700 }}>{won(r.sale)}</td>
                    <td>
                      {r.feeTotal > 0 ? won(Math.round((r.sale * r.feeTotal) / 100)) : "-"}
                      {r.feeTotal > 0 && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>판매가의 {pct(r.feeTotal)}%</div>}
                    </td>
                    <td>
                      {r.vendor != null ? won(r.vendor) : <span style={{ color: "#b45309" }}>미입력</span>}
                      {r.vendor != null && <div style={{ fontSize: "0.72rem", color: r.payout != null ? "#6b7280" : "#b45309" }}>{r.payout != null ? "입력한 금액" : "예상액 · 미입력"}</div>}
                      {r.supplyActs.map((x) => <button key={x.id} type="button" className="admin-btn admin-btn-secondary" style={{ marginTop: 4, padding: "2px 8px", fontSize: "0.72rem", color: "#1d4ed8" }} onClick={() => openForm(x)}>크루 입력 공급가 확인</button>)}
                      {r.deposit > 0 && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>예치금 {won(r.deposit)} 사용</div>}
                    </td>
                    <td>
                      {r.crewTotal != null ? `${won(r.crewTotal)}${r.cardCrewRate == null ? ` (판매가의 ${pct(Number(r.crewRate))}%)` : ""}` : <span style={{ color: "#b45309" }}>{r.linked ? "수수료율 미입력" : "방송 일정 없음"}</span>}
                      {r.cardCrewRate != null && r.sale > r.cardSale && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>이체 {won(r.sale - r.cardSale)} × {pct(Number(r.crewRate))}%</div>}
                      {r.cardCrewRate != null && r.cardSale > 0 && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>카드 {won(r.cardSale)} × {pct(Number(r.cardCrewRate))}%</div>}
                      {r.each != null && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{r.crewNames.split(" + ").map((n) => `${n} ${won(r.each!)}`).join(" · ")}</div>}
                      {r.bonuses.map((b) => (
                        <div key={b.id} style={{ marginTop: 4, fontSize: "0.72rem", fontWeight: 700, color: b.ok ? (b.reached ? "#15803d" : "#6b7280") : "#dc2626" }}>
                          {b.rule.keyword} {b.qty}/{b.rule.min}개 (반품 제외) · {b.ok ? (b.reached ? "✅ 보너스 적용됨" : "기본 비율") : `⚠️ 비율을 이체 ${pct(b.cash)}%·카드 ${pct(b.card)}%로 수정`}
                          {b.other > 0 && <div style={{ fontWeight: 500, color: "#6b7280" }}>그 외 상품 {b.other}개 (번호로만 적은 {b.rule.keyword}가 있는지 확인)</div>}
                        </div>
                      ))}
                    </td>
                    <td style={{ color: "#15803d", fontWeight: 700 }}>
                      {r.house != null ? won(r.house) : "-"}
                      <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#6b7280" }}>카드 수수료 {won(r.cardFee)}{r.hasVat && ` · 부가세(예상) ${won(r.vat)}${r.invoice ? " (계산서 공제 후)" : ""}`} 뺀 금액</div>
                    </td>
                    <td>
                      {won(r.ship)}
                      {freeShipOf(r.actIds) > 0 && <div style={{ fontSize: "0.72rem", color: "#dc2626" }}>무료배송 {won(freeShipOf(r.actIds))} 크루 차감</div>}
                    </td>
                  </tr>
                ))}
                <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f9fafb" }}>
                  <td colSpan={2}>합계</td>
                  <td>{won(settleSum((r) => r.gross))}</td>
                  <td>{won(settleSum((r) => r.sale))}</td>
                  <td>{won(settleSum((r) => Math.round((r.sale * r.feeTotal) / 100)))}</td>
                  <td>{won(settleSum((r) => r.vendor ?? 0))}</td>
                  <td>{won(settleSum((r) => r.crewTotal ?? 0))}</td>
                  <td>{won(settleSum((r) => r.house ?? 0))}</td>
                  <td>{won(settleSum((r) => r.ship))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            입금완료 주문 기준. 총 판매가 = 입금 총액 - 택배비. 크루매출 = 총 판매가 × 총 수수료율. 아임모델 수익 = 총 판매가 - 업체공급가 - 크루 수수료 - 카드 수수료 + 예치금 사용액. 카드 비율이 따로 있는 방송은 주문별로 계산해 더하고, 아임모델 수익에서 부가세(예상)도 뺍니다. 계산서를 받는 업체는 업체공급가(부가세 포함)의 1/11을 부가세에서 공제합니다. 수수료율과 업체공급가는 방송 수정에서 입력하며, 업체공급가를 비워두면 판매가에서 수수료를 뺀 금액으로 예상합니다.
          </p>
        </div>
      )}

      {supplyRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🏢 {Number(month.slice(5))}월 업체별 공급가</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>업체</th><th>방송</th><th>공급가 합계</th><th>예치금 사용</th><th>실제 보낸 금액</th><th>공급가 미입력</th></tr>
              </thead>
              <tbody>
                {[...supplyRows, { name: "합계", ...supplyTotal }].map((r, i) => (
                  <tr key={i} style={{ whiteSpace: "nowrap", ...(i === supplyRows.length ? { fontWeight: 700, background: "#f9fafb" } : {}) }}>
                    <td style={{ fontWeight: 700 }}>{r.name}</td>
                    <td>{r.count}건</td>
                    <td>{won(r.payout)}</td>
                    <td>{r.deposit ? won(-r.deposit) : "-"}</td>
                    <td style={{ fontWeight: 700 }}>{won(r.payout - r.deposit)}</td>
                    <td style={{ color: r.missing ? "#b45309" : undefined }}>{r.missing ? `${r.missing}건` : "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>방송 수정에서 입력한 공급가만 더한 금액입니다(예상액 제외). 앱 결제 주문의 업체 정산은 &quot;업체 정산&quot; 메뉴에 있습니다.</p>
        </div>
      )}

      {productRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🛍️ {Number(month.slice(5))}월 상품별 판매 (주문서)</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>상품</th><th>주문</th><th>수량</th><th>판매가</th></tr>
              </thead>
              <tbody>
                {productRows.map((r) => (
                  <tr key={r.name}>
                    <td style={{ fontWeight: 700 }}>{r.name}</td>
                    <td>{num(r.orders)}건</td>
                    <td>{num(r.qty)}개{r.noQty > 0 && <span style={{ fontSize: "0.72rem", color: "#b45309" }}> · 수량 확인 필요 {r.noQty}건</span>}</td>
                    <td style={{ color: "#15803d", fontWeight: 700 }}>{won(r.sale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            입금완료 주문 기준, 택배비 제외. 주문서에 적힌 상품명이 다르면 다른 상품으로 나뉩니다. 앱 방송과 다른 채널의 매출은 포함되지 않습니다.
          </p>
        </div>
      )}

      {shipRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>
            📦 {Number(month.slice(5))}월 택배 종합: {num(shipTotal.count)}건 · {won(shipTotal.fee)}
            {shipTotal.unknown > 0 && <span style={{ color: "#b45309", fontSize: "0.8rem" }}> · 택배비 확인 필요 {shipTotal.unknown}건 (시트의 입금금액·합계를 확인하세요)</span>}
          </p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>방송날짜</th><th>방송</th><th>구분</th><th>택배건수</th><th>택배비</th></tr>
              </thead>
              <tbody>
                {shipRows.map((r) => (
                  <tr key={r.key}>
                    <td>{r.date}</td>
                    <td style={{ fontWeight: 700 }}>{r.label}</td>
                    <td>{r.source}</td>
                    <td>{r.count}건</td>
                    <td>{won(r.fee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            주문서 = 입금완료 주문, 같은 방송날짜·연락처는 1건으로 묶음 · 앱 = 결제완료 주문 수와 고객이 낸 배송비(무료배송은 0원).
          </p>
        </div>
      )}

      <div className="admin-card" style={{ marginBottom: "1rem" }}>
        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", padding: "0.75rem 1rem 0", alignItems: "center" }}>
          <div role="group" aria-label="방송 구분" style={{ display: "flex", gap: 2, background: "#f3f4f6", padding: 2, borderRadius: 8, marginRight: "0.5rem" }}>
            {(Object.keys(SCOPE_LABEL) as Scope[]).map((k) => (
              <button key={k} onClick={() => setScope(k)} aria-pressed={scope === k} className="admin-btn admin-btn-sm" style={{ border: 0, fontWeight: 700, background: scope === k ? "#111827" : "transparent", color: scope === k ? "#fff" : "#4b5563" }}>
                {SCOPE_LABEL[k]}
              </button>
            ))}
          </div>
          {(Object.keys(GROUP_LABEL) as GroupKey[]).map((k) => (
            <button key={k} onClick={() => setGroupBy(k)} className={`admin-btn admin-btn-sm ${groupBy === k ? "admin-btn-primary" : "admin-btn-secondary"}`} aria-pressed={groupBy === k}>
              {GROUP_LABEL[k]}
            </button>
          ))}
        </div>
        <div className="admin-table-wrap">
          {summary.length === 0 ? (
            <div style={{ padding: "1.5rem", textAlign: "center", color: "#9ca3af", fontSize: "0.85rem" }}>이 달 집계할 방송이 없습니다</div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr><th>{GROUP_LABEL[groupBy].replace("별", "")}</th><th>방송수</th><th>방송시간</th><th>매출</th><th>조회수</th><th>시간당 매출</th>{showPay && <th>실지급액 (주문서, 차감 전)</th>}</tr>
              </thead>
              <tbody>
                {summary.map((r) => (
                  <tr key={r.label}>
                    <td style={{ fontWeight: 700 }}>{r.label}</td>
                    <td>{r.count}회</td>
                    <td>{r.minutes ? `${Math.floor(r.minutes / 60)}시간 ${r.minutes % 60}분` : "-"}</td>
                    <td style={{ color: "#15803d", fontWeight: 700 }}>{won(r.sales)}</td>
                    <td>{num(r.views)}</td>
                    <td>{r.minutes ? won(Math.round((r.sales / r.minutes) * 60)) : "-"}</td>
                    {showPay && <td style={{ fontWeight: 700 }}>{won(((c) => (c ? c.total - c.tax : 0))(crewPay.find((c) => c.name === r.label)))}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
          내부 = 아임모델 라이브 앱 방송(결제완료 주문·시청자 자동, 같은 크루가 2시간 이내에 시작한 방송은 동시 송출로 보고 한 방송으로 합침) · 외부 = 그 외 채널 입력값 + 주문서 입금완료분.
          취소된 방송 제외. 공동 방송 매출은 크루별 집계에서 출연 크루에게 똑같이 나눠 반영됩니다(2명이면 5:5).
        </p>
      </div>

      {brandRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🏷️ {Number(month.slice(5))}월 브랜드별 매출</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>브랜드</th><th>방송날짜</th><th>방송</th><th>채널 매출</th><th>주문서 매출</th><th>총매출</th><th>조회수</th></tr>
              </thead>
              {brandRows.map((b) => (
                <tbody key={b.name}>
                  <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f9fafb" }}>
                    <td colSpan={5}>{b.name} · 방송 {b.rows.length}건{brandTotal > 0 && ` · 전체의 ${Math.round((b.sales / brandTotal) * 100)}%`}</td>
                    <td style={{ color: "#15803d" }}>{won(b.sales)}</td>
                    <td>{num(b.views)}</td>
                  </tr>
                  {b.rows.map(({ a, m }) => (
                    <tr key={a.id}>
                      <td />
                      <td style={{ whiteSpace: "nowrap" }}>{localDate(a.scheduled_at)}</td>
                      <td>{a.title}<div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{a.crew_label} · {m.chs.map((c) => PLATFORM_LABEL[c.platform] ?? c.platform).join(", ")}</div></td>
                      <td style={{ whiteSpace: "nowrap" }}>{won(m.sales - m.form.paidTotal)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{won(m.form.paidTotal)}</td>
                      <td style={{ whiteSpace: "nowrap", fontWeight: 700 }}>{won(m.sales)}</td>
                      <td>{num(m.views)}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            매출 높은 브랜드 순, 취소된 방송 제외. 주문서 매출은 입금완료 주문에서 택배비와 카드 수수료를 뺀 금액입니다. 브랜드는 아래 방송별 매출의 수정 버튼에서 지정합니다.
          </p>
        </div>
      )}

      {taxRows.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🧾 {Number(month.slice(5))}월 크루별 원천징수 (주문서)</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>크루</th><th>이름</th><th>대상 방송</th><th>대상 금액 (세전)</th><th>원천세 3.3%</th><th>실지급액</th></tr>
              </thead>
              <tbody>
                {taxRows.map((r) => (
                  <tr key={r.name} style={{ whiteSpace: "nowrap" }}>
                    <td style={{ fontWeight: 700 }}>{r.name}</td>
                    <td>{r.realName}</td>
                    <td>{r.count}건</td>
                    <td>{won(r.fee)}</td>
                    <td style={{ fontWeight: 700 }}>{won(r.tax)}</td>
                    <td>{won(r.fee - r.tax)}</td>
                  </tr>
                ))}
                <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f3f4f6" }}>
                  <td colSpan={3}>합계</td>
                  <td>{won(taxSum.fee)}</td>
                  <td>{won(taxSum.tax)}</td>
                  <td>{won(taxSum.fee - taxSum.tax)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            2026년 12월 방송부터 모든 방송의 크루 정산금에서 3.3%를 뺍니다. 수수료율을 입력한 방송만 나옵니다. 앱 방송 주문의 원천세는 &quot;크루 정산&quot; 메뉴의 &quot;앱 결제 정산&quot;에 따로 있습니다.
          </p>
        </div>
      )}

      {crewPay.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>💸 {Number(month.slice(5))}월 크루별 지급 내역 (주문서)</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>크루</th><th>방송날짜</th><th>방송</th><th>총 판매가</th><th>크루매출</th><th>1인 수수료율 (판매가의 %)</th><th>세전 정산금</th><th>원천세 3.3%</th><th>실지급액</th></tr>
              </thead>
              {crewPay.map((c) => (
                <tbody key={c.name}>
                  {c.rows.map((r) => (
                    <tr key={r.key} style={{ whiteSpace: "nowrap" }}>
                      <td style={{ fontWeight: 700 }}>{c.name}</td>
                      <td>{r.date}</td>
                      <td>{r.label}</td>
                      <td>{won(r.sale)}</td>
                      <td>{r.feeTotal > 0 ? won(Math.round((r.sale * r.feeTotal) / 100)) : "-"}</td>
                      <td>{eachRateText(r)}</td>
                      <td>{r.each != null ? won(r.each) : <span style={{ color: "#b45309" }}>수수료율 미입력</span>}</td>
                      <td>{r.each != null ? `-${won(r.tax)}` : "-"}</td>
                      <td style={{ fontWeight: 700 }}>{r.each != null ? won(r.each - r.tax) : "-"}</td>
                    </tr>
                  ))}
                  <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f9fafb" }}>
                    <td colSpan={6}>{c.name} 합계 · 방송 {c.rows.length}건{c.missing > 0 && <span style={{ color: "#b45309" }}> (미입력 {c.missing}건 제외)</span>}</td>
                    <td>{won(c.total)}</td>
                    <td>{c.tax ? `-${won(c.tax)}` : "-"}</td>
                    <td style={{ color: "#15803d" }}>{won(c.total - c.tax)}</td>
                  </tr>
                  {((r) => r && (
                    <>
                      {extrasOf(r).map((x, i) => (
                        <tr key={i} style={{ background: "#fffbeb" }}>
                          <td style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{c.name}</td>
                          <td style={{ whiteSpace: "nowrap" }}>{x.date || "-"}</td>
                          <td colSpan={6}>{x.text}</td>
                          <td style={{ whiteSpace: "nowrap", fontWeight: 700, color: x.amount < 0 ? "#dc2626" : "#111827" }}>{won(x.amount)}</td>
                        </tr>
                      ))}
                      <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#fef2f2" }}>
                        <td colSpan={8}>{c.name} {r.closing ? "마감 금액" : "최종 지급 예정"}{r.net < 0 && " · 지급 없음, 다음 달로 이월"}</td>
                        <td style={{ color: "#dc2626" }}>{won(r.net)}</td>
                      </tr>
                    </>
                  ))(adjustOf(c.name))}
                </tbody>
              ))}
              <tbody>
                <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f3f4f6" }}>
                  <td colSpan={6}>전체 크루 지급 합계{crewPay.some((c) => adjustOf(c.name)) && " (환불·차감 반영 전)"}</td>
                  <td>{won(crewPay.reduce((t, c) => t + c.total, 0))}</td>
                  <td>{taxSum.tax ? `-${won(taxSum.tax)}` : "-"}</td>
                  <td>{won(crewPay.reduce((t, c) => t + c.total - c.tax, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            주문서 입금완료 주문 기준으로 크루에게 지급할 금액이며, 실제 송금 여부는 표시하지 않습니다. 앱 방송 주문의 크루 정산은 &quot;크루 정산&quot; 메뉴의 &quot;앱 결제 정산&quot;에서 확인하세요.
          </p>
        </div>
      )}

      {byCrew.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>크루 (주문서)</th><th>주문</th><th>주문합계</th><th>입금완료</th><th>미입금</th><th>발송대기</th><th>단가 미입력</th></tr>
              </thead>
              <tbody>
                {byCrew.map((c) => (
                  <tr key={c.label}>
                    <td style={{ fontWeight: 700 }}>{c.label}</td>
                    <td>{c.count}건</td>
                    <td>{won(c.total)}</td>
                    <td style={{ color: "#15803d", fontWeight: 700 }}>{won(c.paidTotal)}</td>
                    <td>{c.unpaid}건</td>
                    <td>{c.unshipped}건</td>
                    <td style={{ color: c.noPrice ? "#b45309" : undefined }}>{c.noPrice}건</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>)}

      <div className="admin-card">
        {isSales && <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🎬 {Number(month.slice(5))}월 방송별 매출</p>}
        <div className="admin-table-wrap">
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</div>
          ) : monthActivities.length === 0 ? (
            <div className="admin-empty">
              <div className="admin-empty-icon">📅</div>
              <p className="admin-empty-title">이 달에 등록된 방송이 없습니다</p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr style={{ whiteSpace: "nowrap" }}><th>방송일시</th><th>크루</th><th>브랜드·장소</th><th>채널 (매출·조회수)</th><th>제목</th><th>상태</th>{isSales && <><th>주문서 주문</th><th>택배</th><th>총매출</th></>}<th>관리</th></tr>
              </thead>
              <tbody>
                {monthActivities.map((a) => {
                  const m = metricsOf(a);
                  const s = m.form;
                  const st = STATUS_STYLE[a.status] ?? STATUS_STYLE.canceled;
                  return (
                    <tr key={a.id}>
                      <td style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                        {new Date(a.scheduled_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" })}
                        {a.ended_at && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>~ {fmtTime(a.ended_at)} ({m.minutes}분)</div>}
                      </td>
                      <td style={{ fontSize: "0.82rem", fontWeight: 700, whiteSpace: "nowrap" }}>
                        {a.crew_label}
                        {a.crew_ids.length > 0 && <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#6b7280" }}>{crewNames(a)}</div>}
                      </td>
                      <td style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>
                        <div style={{ fontWeight: 700 }}>{vendorName(a.vendor_id)}</div>
                        <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>{locationText(a.location_type, a.location_detail, locationNames)}</div>
                      </td>
                      <td style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                        {m.chs.map((c) => (
                          <div key={c.platform}>
                            <b>{PLATFORM_LABEL[c.platform] ?? c.platform}</b>{" "}
                            {c.live_stream_id
                              ? <span style={{ color: "#2563eb" }}>{won(chSales(c))} · {num(chViews(c))}명 (자동)</span>
                              : <span style={{ color: c.sales == null && c.views == null ? "#b45309" : undefined }}>{c.sales == null && c.views == null ? "결과 미입력" : `${won(c.sales ?? 0)} · ${num(c.views ?? 0)}회`}</span>}
                          </div>
                        ))}
                      </td>
                      <td style={{ maxWidth: 240, fontSize: "0.85rem", wordBreak: "keep-all" }}>
                        {a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: "#2563eb" }}>{a.title}</a> : a.title}
                        {a.memo && <div style={{ fontSize: "0.72rem", color: "#9ca3af", whiteSpace: "pre-wrap" }}>{a.memo}</div>}
                        {a.reported_at && (
                          <div style={{ marginTop: 4, padding: "4px 6px", borderRadius: 6, fontSize: "0.74rem", whiteSpace: "pre-wrap", background: isUnchecked(a) ? "#fdf2f8" : "#f9fafb", color: "#374151" }}>
                            📝 {a.report_note || "특이사항 없음"}
                            {isUnchecked(a) && (
                              <button onClick={() => handleCheck(a)} className="admin-btn admin-btn-sm" style={{ marginLeft: 6, fontSize: "0.68rem", padding: "1px 8px", color: "#db2777", borderColor: "#f9a8d4" }}>
                                새 기재 · 확인
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 9999, fontSize: "0.75rem", fontWeight: 700, whiteSpace: "nowrap", background: st.bg, color: st.fg }}>
                          {STATUS_LABEL[a.status] ?? a.status}
                        </span>
                        {a.status === "rejected" && a.reject_reason && <div style={{ marginTop: 4, fontSize: "0.72rem", color: "#6b7280" }}>{a.reject_reason}</div>}
                        {(isAwaitingReport(a) || isUpcoming(a)) && (
                          <div style={{ marginTop: 4 }}>
                            {isAwaitingReport(a) && <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 9999, fontSize: "0.72rem", fontWeight: 700, background: "#fff7ed", color: "#c2410c" }}>기재 대기</span>}
                            <select
                              className="admin-input"
                              value=""
                              disabled={reminding === a.id}
                              onChange={(e) => handleRemind(a, e.target.value)}
                              aria-label={isUpcoming(a) ? "방송 일정 안내 보내기" : "기재 요청 보내기"}
                              style={{ display: "block", marginTop: 4, padding: "2px 6px", fontSize: "0.72rem", height: "auto", minWidth: 0, width: "auto" }}
                            >
                              <option value="">{reminding === a.id ? "발송 중…" : isUpcoming(a) ? "일정 안내 ▾" : "기재 요청 ▾"}</option>
                              <option value="push">앱 알림</option>
                              <option value="kakao">카카오톡</option>
                              <option value="sms">문자</option>
                              {isUpcoming(a) && a.vendor_id && <option value="vendor">업체 문자</option>}
                            </select>
                          </div>
                        )}
                      </td>
                      {isSales && (<>
                      <td style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                        {s.count}건 · 입금 {won(s.paidTotal)}
                        {(s.unpaid > 0 || s.unshipped > 0) && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>미입금 {s.unpaid} · 발송대기 {s.unshipped}</div>}
                      </td>
                      <td style={{ fontSize: "0.78rem", whiteSpace: "nowrap" }}>
                        {m.ship.count}건 · {won(m.ship.fee)}
                        {s.shipUnknown > 0 && <div style={{ fontSize: "0.72rem", color: "#b45309" }}>확인 필요 {s.shipUnknown}건</div>}
                      </td>
                      <td style={{ fontSize: "0.85rem", color: "#15803d", fontWeight: 700, whiteSpace: "nowrap" }}>
                        {won(m.sales)}
                        <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#6b7280" }}>조회 {num(m.views)}</div>
                      </td>
                      </>)}
                      <td>
                        {a.source === "internal" ? (
                          <span style={{ fontSize: "0.72rem", color: "#2563eb" }} title="라이브 관리의 앱 방송이 자동으로 들어온 행입니다. 장소·브랜드를 지정하려면 방송 등록에서 아임모델 라이브 앱 채널로 연결하세요.">앱 라이브 자동</span>
                        ) : (
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button onClick={() => openForm(a)} className="admin-btn admin-btn-secondary admin-btn-sm">수정</button>
                          {!isSales && <button onClick={() => handleDelete(a)} className="admin-btn admin-btn-sm" style={{ borderColor: "#ef4444", color: "#ef4444", backgroundColor: "#fef2f2", fontSize: "0.72rem" }}>삭제</button>}
                        </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editing && (
        <div className="admin-modal-overlay">
          <div className="admin-modal-container" style={{ maxWidth: 620 }}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">{editing === "new" ? "방송 등록" : "방송 수정"}</h2>
              <button onClick={() => setEditing(null)} className="admin-modal-close-btn" aria-label="닫기">✕</button>
            </div>
            <div className="admin-modal-body" style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div className="admin-field">
                <label className="admin-label admin-label-required" htmlFor="ea-label">방송 크루 이름</label>
                <input id="ea-label" className="admin-input" list="ea-labels" value={form.crew_label} onChange={(e) => { const v = e.target.value; const prev = editing === "new" ? activities.find((x) => x.crew_label === v) : undefined; setForm((f) => ({ ...f, crew_label: v, ...(prev ? { crew_ids: prev.crew_ids, } : {}) })); if (prev) setForm(withRates); }} placeholder="예: 핸썸언니 라이브" />
                <datalist id="ea-labels">{crewLabels.map((l) => <option key={l} value={l} />)}</datalist>
                <p className="admin-input-hint">크루 화면과 주문 내역에 보이는 이름입니다. 주문 링크로 받은 주문은 이 방송에 자동으로 연결됩니다.</p>
              </div>
              <div className="admin-field">
                <span className="admin-label">출연 크루 (공동 방송이면 모두 선택)</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 1rem" }}>
                  {crews.filter((c) => !c.deleted_at || form.crew_ids.includes(c.id)).map((c) => (
                    <label key={c.id} style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.85rem", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={form.crew_ids.includes(c.id)}
                        onChange={(e) => setForm((f) => { const crew_ids = e.target.checked ? [...f.crew_ids, c.id] : f.crew_ids.filter((x) => x !== c.id); return withRates({ ...f, crew_ids }); })}
                      />
                      {c.nickname || c.name} ({c.name})
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-vendor">브랜드</label>
                  <select id="ea-vendor" className="admin-select" value={form.vendor_id} onChange={(e) => { const v = e.target.value; setForm((f) => withRates({ ...f, vendor_id: v, fee_total: defaultTotal(v) })); }}>
                    <option value="">(선택 안 함)</option>
                    {vendors.filter((v) => v.is_active || v.id === form.vendor_id).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                  <p className="admin-input-hint">브랜드는 &quot;업체 관리&quot;에서 추가합니다.</p>
                </div>
                <div className="admin-field">
                  <label className="admin-label admin-label-required" htmlFor="ea-status">상태</label>
                  <select id="ea-status" className="admin-select" value={form.status} onChange={set("status")} disabled={form.status === "requested"}>
                    {Object.entries(STATUS_LABEL).filter(([v]) => !["requested", "rejected"].includes(v) || v === form.status).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: "0.75rem" }}>
                <div className="admin-field">
                  <label className="admin-label admin-label-required" htmlFor="ea-loc">장소</label>
                  <select id="ea-loc" className="admin-select" value={form.location_type} onChange={set("location_type")}>
                    {LOCATIONS.map((v) => <option key={v} value={v}>{v === "onsite" ? "기타 장소 (직접 입력)" : locationNames[v]}</option>)}
                  </select>
                  {form.location_type !== "onsite" && <button type="button" className="admin-btn admin-btn-secondary admin-btn-sm" style={{ marginTop: 6 }} onClick={handleRenameLocation}>✏️ 장소 이름 변경</button>}
                </div>
                {form.location_type === "onsite" && (
                  <div className="admin-field">
                    <label className="admin-label admin-label-required" htmlFor="ea-locd">장소 입력</label>
                    <input id="ea-locd" className="admin-input" value={form.location_detail} onChange={set("location_detail")} maxLength={200} placeholder="예: 소고 성수 매장" />
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="admin-field">
                  <label className="admin-label admin-label-required" htmlFor="ea-at">시작</label>
                  <input id="ea-at" type="datetime-local" className="admin-input" value={form.scheduled_at} onChange={(e) => { const scheduled_at = e.target.value; setForm((f) => withDate(f, scheduled_at)); }} />
                </div>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-end">종료</label>
                  <input id="ea-end" type="datetime-local" className="admin-input" value={form.ended_at} onChange={set("ended_at")} min={form.scheduled_at || undefined} />
                </div>
              </div>
              <div className="admin-field">
                <span className="admin-label admin-label-required">송출 채널 · 결과</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 1rem", marginBottom: "0.5rem" }}>
                  {Object.entries(PLATFORM_LABEL).filter(([v]) => !PAUSED_PLATFORMS.includes(v) || form.channels.some((c) => c.platform === v)).map(([v, l]) => (
                    <label key={v} style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.85rem", cursor: "pointer" }}>
                      <input type="checkbox" checked={form.channels.some((c) => c.platform === v)} onChange={(e) => toggleChannel(v, e.target.checked)} />
                      {l}
                    </label>
                  ))}
                </div>
                {form.channels.map((c) => (
                  <div key={c.platform} style={{ display: "grid", gridTemplateColumns: "7rem 1fr 1fr", gap: "0.5rem", alignItems: "center", marginBottom: "0.4rem" }}>
                    <b style={{ fontSize: "0.82rem" }}>{PLATFORM_LABEL[c.platform]}</b>
                    {c.platform === "modelbeauty" ? (
                      <>
                        <select className="admin-select" value={c.live_stream_id} onChange={(e) => setChannel(c.platform, { live_stream_id: e.target.value })} aria-label="연결할 앱 라이브" style={{ gridColumn: c.live_stream_id ? "span 2" : undefined }}>
                          <option value="">(앱 라이브 연결 안 함 · 수기 입력)</option>
                          {streams.map((st) => <option key={st.id} value={st.id}>{st.scheduled_at ? `${localDate(st.scheduled_at)} ` : ""}{st.title}</option>)}
                        </select>
                        {!c.live_stream_id && <input className="admin-input" inputMode="numeric" placeholder="매출(원)" value={c.sales} onChange={(e) => setChannel(c.platform, { sales: e.target.value })} aria-label="아임모델 라이브 앱 매출" />}
                      </>
                    ) : (
                      <>
                        <input className="admin-input" inputMode="numeric" placeholder="매출(원)" value={c.sales} onChange={(e) => setChannel(c.platform, { sales: e.target.value })} aria-label={`${PLATFORM_LABEL[c.platform]} 매출`} />
                        <input className="admin-input" inputMode="numeric" placeholder="조회수" value={c.views} onChange={(e) => setChannel(c.platform, { views: e.target.value })} aria-label={`${PLATFORM_LABEL[c.platform]} 조회수`} />
                      </>
                    )}
                  </div>
                ))}
                <p className="admin-input-hint">
                  방송 후 각 플랫폼 화면을 보고 입력하세요. 비워두면 &quot;결과 미입력&quot;으로 표시됩니다. 아임모델 라이브 앱 방송를 연결하면 결제완료 매출·시청자가 자동 집계됩니다.
                  주문 링크로 받은 주문은 자동 합산되니 채널 매출에 중복 입력하지 마세요.
                </p>
              </div>
              <div className="admin-field">
                <label className="admin-label admin-label-required" htmlFor="ea-title">제목·내용</label>
                <input id="ea-title" className="admin-input" value={form.title} onChange={set("title")} placeholder="예: 겨울 니트 라이브" maxLength={200} />
              </div>
              <div className="admin-field">
                <label className="admin-label" htmlFor="ea-url">방송 링크</label>
                <input id="ea-url" className="admin-input" value={form.url} onChange={set("url")} placeholder="https://" />
                <p className="admin-input-hint">유튜브 영상 링크를 넣으면 개인 계정 방송도 조회수가 자동으로 들어옵니다. (유튜브 채널 체크 필요)</p>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-fee-total">총 수수료율 (판매가의 %)</label>
                  <input id="ea-fee-total" className="admin-input" type="number" min={0} max={100} step="0.01" value={form.fee_total} onChange={set("fee_total")} placeholder="예: 30" />
                  <p className="admin-input-hint">브랜드를 고르면 업체 관리의 수수료율이 들어갑니다. 이 금액이 크루매출이 됩니다.</p>
                </div>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-crew-rate">크루 수수료율 (판매가의 %)</label>
                  <input id="ea-crew-rate" className="admin-input" type="number" min={0} max={100} step="any" value={form.crew_rate} onChange={set("crew_rate")} placeholder="예: 18" />
                  <p className="admin-input-hint">{form.crew_rate ? `${form.crew_ids.length > 1 ? `${form.crew_ids.length}명 · 1인당 ${pct(Number(form.crew_rate) / form.crew_ids.length)}% · ` : ""}아임모델 ${pct(Number(form.fee_total) - Number(form.crew_rate))}%` : "출연 크루 전체 비율입니다."}</p>
                </div>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-card-rate">카드결제 크루 수수료율 (판매가의 %)</label>
                  <input id="ea-card-rate" className="admin-input" type="number" min={0} max={100} step="any" value={form.card_crew_rate} onChange={set("card_crew_rate")} placeholder="비우면 위와 같음" />
                  <p className="admin-input-hint">{form.card_crew_rate && form.crew_ids.length > 1 ? `1인당 ${pct(Number(form.card_crew_rate) / form.crew_ids.length)}%` : "카드·개인결제창 주문에만 적용됩니다."}</p>
                </div>
                <div className="admin-field">
                  <label className="admin-label" htmlFor="ea-card-fee">카드 수수료율 (%)</label>
                  <input id="ea-card-fee" className="admin-input" type="number" min={0} max={100} step="0.01" value={form.card_fee_rate} onChange={set("card_fee_rate")} placeholder="예: 4.4" />
                  <p className="admin-input-hint">카드결제 크루 수수료율과 함께 넣거나 함께 비워주세요.</p>
                </div>
              </div>
              <p className="admin-input-hint">크루 정산금에서는 원천세 3.3%가 항상 빠지고, 크루 화면의 내 정산금도 뺀 금액으로 표시됩니다.</p>
              <div className="admin-field">
                <label className="admin-label" htmlFor="ea-payout">업체공급가 (총액, 원)</label>
                <input id="ea-payout" className="admin-input" inputMode="numeric" value={form.vendor_payout} onChange={set("vendor_payout")} placeholder="예: 292600" />
                <p className="admin-input-hint">이 방송에서 판매된 상품의 공급가 합계입니다. 부가세가 따로 붙으면 부가세까지 더한 금액을 넣어주세요. 크루에게는 보이지 않습니다. 예치금을 쓰더라도 원래 공급가를 그대로 넣어주세요.</p>
                {crewSupply && (
                  <div style={{ marginTop: 8, padding: "0.75rem", borderRadius: 8, background: "#eff6ff", fontSize: "0.85rem", color: "#111827" }}>
                    <b>크루가 입력한 공급가</b>
                    {crewSupply.map((i) => (
                      <div key={i.name} style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4 }}><span>{i.name} × {i.qty}</span><span style={{ whiteSpace: "nowrap", color: i.price == null ? "#b45309" : undefined }}>{i.price == null ? "미입력" : `${won(i.price)} → ${won(i.price * i.qty)}`}</span></div>
                    ))}
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
                      <b>{supplySum == null ? "공급가가 빠진 상품이 있어 합계를 낼 수 없습니다" : `합계 ${won(supplySum)}${supplyVat ? " (부가세 10% 더함)" : ""}`}</b>
                      {supplySum != null && <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setForm((f) => ({ ...f, vendor_payout: String(supplySum) }))}>이 금액 넣기</button>}
                    </div>
                    <p className="admin-input-hint">금액을 넣고 저장해야 정산에 반영됩니다. 저장하면 크루는 더 고칠 수 없습니다.</p>
                  </div>
                )}
              </div>
              {dep.balance > 0 && (
                <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", cursor: "pointer" }}>
                  <input type="checkbox" checked={form.use_deposit} onChange={(e) => setForm((f) => ({ ...f, use_deposit: e.target.checked }))} style={{ marginTop: 3 }} />
                  <span>
                    <span style={{ fontWeight: 600, fontSize: "0.875rem" }}>예치금(디파짓) 사용 · 쓸 수 있는 금액 {won(dep.balance)}</span>
                    <span className="admin-input-hint" style={{ display: "block" }}>
                      {!form.use_deposit ? "이번 방송에는 예치금을 쓰지 않습니다." : dep.payout ? <>공급가 {won(dep.payout)} - 예치금 {won(dep.used)} = <b>업체에 보낼 금액 {won(dep.payout - dep.used)}</b></> : "업체공급가를 넣으면 보낼 금액이 계산됩니다."}
                    </span>
                  </span>
                </label>
              )}
              <div className="admin-field">
                <label className="admin-label" htmlFor="ea-memo">메모</label>
                <textarea id="ea-memo" className="admin-textarea" rows={3} value={form.memo} onChange={set("memo")} maxLength={2000} />
              </div>
            </div>
            <div className="admin-modal-footer">
              <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setEditing(null)}>취소</button>
              <button type="button" className="admin-btn admin-btn-primary" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
