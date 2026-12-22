// 앱 라이브 주문서(live_form_orders) 공용: 방송 연결, 입력 검증, 조회

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import type { AppOrder } from "@/lib/live-order-sheet";
import { CONFIRMED_STATUSES } from "@/lib/external-activity";

type Admin = ReturnType<typeof createSupabaseAdmin>;

export const NOTICE_KEY = "live_order_notice"; // system_settings: 고객에게 보여줄 입금 계좌 안내 (문자열)
export const CARD_MIN = 100_000;

/** 크루별 고정 주소: 출연 크루 id 앞 8자리. 공동 방송은 두 크루를 "-"로 잇는다 */
export const crewSlug = (ids: string[]) => ids.map((id) => id.slice(0, 8)).sort().join("-");

/** 주문을 받는 방송: 시작 3시간 전 ~ 시작 후 3일 (다음 방송이 열리면 고정 주소는 다음 방송으로 넘어간다) */
export async function openActivities(admin: Admin) {
  const now = Date.now();
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id, crew_label, crew_ids, title, scheduled_at")
    .in("status", CONFIRMED_STATUSES)
    .gt("scheduled_at", new Date(now - 3 * 86400_000).toISOString())
    .lte("scheduled_at", new Date(now + 3 * 3600_000).toISOString())
    .order("scheduled_at", { ascending: false });
  if (error) throw error;
  return data as { id: string; crew_label: string; crew_ids: string[]; title: string; scheduled_at: string }[];
}

export async function orderNotice(admin: Admin): Promise<string> {
  const { data, error } = await admin.from("system_settings").select("value").eq("key", NOTICE_KEY).maybeSingle();
  if (error) throw error;
  return typeof data?.value === "string" ? data.value : "";
}

export function parseOrder(body: any) {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const product_name = text(body?.productName);
  const option_text = text(body?.optionText);
  const customer_name = text(body?.name);
  const depositor_name = text(body?.depositorName);
  const address = text(body?.address);
  const phone = text(body?.phone).replace(/\D/g, "");
  const quantity = Number(body?.quantity);

  if (!product_name || product_name.length > 200) return { error: "제품번호 또는 상품명을 입력해주세요." };
  if (option_text.length > 200) return { error: "옵션은 200자 이내로 입력해주세요." };
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) return { error: "수량을 확인해주세요." };
  if (!customer_name || customer_name.length > 50) return { error: "이름을 입력해주세요." };
  if (depositor_name.length > 50) return { error: "입금자명은 50자 이내로 입력해주세요." };
  if (!/^01\d{8,9}$/.test(phone)) return { error: "휴대폰 번호를 정확히 입력해주세요." };
  if (!address || address.length > 300) return { error: "배송받을 주소를 입력해주세요. (300자 이내)" };
  return {
    data: { product_name, option_text: option_text || null, quantity, customer_name, depositor_name: depositor_name || null, phone, address, wants_card: body?.wantsCard === true },
  };
}

export type FormOrder = AppOrder & {
  customer_name: string;
  depositor_name: string | null;
  address: string;
  wants_card: boolean;
  consented_at: string | null;
  payment_id: string | null;
  carrier_code: string | null;
  tracking_no: string | null;
  activity: { crew_label: string; title: string; scheduled_at: string };
};

/** 방송 단위로 전부 읽는다 (Supabase 1회 1000행 제한 때문에 나눠서). activityIds 없으면 전체 */
export async function loadFormOrders(admin: Admin, activityIds?: string[]): Promise<FormOrder[]> {
  if (activityIds && !activityIds.length) return [];
  const out: FormOrder[] = [];
  for (let from = 0; ; from += 1000) {
    let q = admin
      .from("live_form_orders")
      .select("*, payment:personal_payments(status), activity:crew_external_activities(crew_label, title, scheduled_at)")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + 999);
    if (activityIds) q = q.in("activity_id", activityIds);
    const { data, error } = await q;
    if (error) throw error;
    out.push(...(data as unknown as FormOrder[]));
    if (data.length < 1000) return out;
  }
}
