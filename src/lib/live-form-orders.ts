// 앱 라이브 주문서(live_form_orders) 공용: 방송 연결, 입력 검증, 조회

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { isPaid, type AppOrder } from "@/lib/live-order-sheet";
import { CONFIRMED_STATUSES, takesLateOrders } from "@/lib/external-activity";

type Admin = ReturnType<typeof createSupabaseAdmin>;

export const NOTICE_KEY = "live_order_notice"; // system_settings: 고객에게 보여줄 입금 계좌 안내 (문자열)
export const CARD_MIN = 100_000;

/** 크루별 고정 주소: 출연 크루 id 앞 8자리. 공동 방송은 두 크루를 "-"로 잇는다 */
export const crewSlug = (ids: string[]) => ids.map((id) => id.slice(0, 8)).sort().join("-");

// shortcut: 공동 방송(핸썸한수다) 링크는 핸썸언니에게만 보여준다. 다른 공동 방송이 생기면 방송별 대표 크루 지정으로 바꿀 것
export const JOINT_LINK_CREW = "7eb66ef3-e111-4ef9-887f-896b78a1e4e6";

/** 앱 라이브 송출 채널과 시작·종료 버튼을 맡는 크루: 단독은 본인, 공동 방송(핸썸한수다)은 핸썸언니 */
export const liveHost = (crewIds: string[]) => (crewIds.includes(JOINT_LINK_CREW) ? JOINT_LINK_CREW : crewIds[0]);

/** 크루 홈에 보여줄 본인 주문서 링크 */
export async function crewOrderLinks(admin: Admin, crew: { id: string; nickname: string }) {
  const links = [{ slug: crewSlug([crew.id]), label: crew.nickname, joint: false }];
  if (crew.id !== JOINT_LINK_CREW) return links;
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("crew_label, crew_ids")
    .contains("crew_ids", [crew.id])
    .in("status", CONFIRMED_STATUSES)
    .order("scheduled_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  for (const a of data) {
    const slug = crewSlug(a.crew_ids);
    if (a.crew_ids.length > 1 && !links.some((l) => l.slug === slug)) links.push({ slug, label: a.crew_label, joint: true });
  }
  return links;
}

/** 주문을 받는 방송: 방송 종료 7일 뒤까지 (다음 방송들도 포함). 크루별 링크는 orderSlot이 2시간 뒤까지로 좁힌다 */
export async function openActivities(admin: Admin) {
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id, crew_label, crew_ids, title, scheduled_at, ended_at")
    .in("status", CONFIRMED_STATUSES)
    .gt("scheduled_at", new Date(Date.now() - 8 * 86400_000).toISOString()) // 방송은 최대 24시간
    .order("scheduled_at");
  if (error) throw error;
  return (data as { id: string; crew_label: string; crew_ids: string[]; title: string; scheduled_at: string; ended_at: string | null }[]).filter((a) => takesLateOrders(a));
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
  activity: { crew_label: string; title: string; scheduled_at: string; card_fee_rate: number | null };
};

/** 방송 단위로 전부 읽는다 (Supabase 1회 1000행 제한 때문에 나눠서). activityIds 없으면 전체 */
export async function loadFormOrders(admin: Admin, activityIds?: string[]): Promise<FormOrder[]> {
  if (activityIds && !activityIds.length) return [];
  const out: FormOrder[] = [];
  for (let from = 0; ; from += 1000) {
    let q = admin
      .from("live_form_orders")
      .select("*, payment:personal_payments(status, paid_at), activity:crew_external_activities(crew_label, title, scheduled_at, card_fee_rate)")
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

/** 크루 본인의 확정 방송 (최근 120일) */
export async function crewActivityIds(admin: Admin, crewId: string): Promise<string[]> {
  // 삭제된 크루는 고객 정보를 볼 수 없다
  const { data: active, error: cErr } = await admin.from("live_crews").select("id").eq("id", crewId).is("deleted_at", null).maybeSingle();
  if (cErr) throw cErr;
  if (!active) return [];
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id")
    .contains("crew_ids", [crewId])
    .in("status", CONFIRMED_STATUSES)
    .gte("scheduled_at", new Date(Date.now() - 120 * 86400_000).toISOString());
  if (error) throw error;
  return data.map((a) => a.id);
}

/** 크루 본인 방송의 입금완료 주문 (취소·반품 제외) */
export const crewPaidOrders = async (admin: Admin, crewId: string) =>
  (await loadFormOrders(admin, await crewActivityIds(admin, crewId))).filter((o) => isPaid(o) && !o.canceled_at);
