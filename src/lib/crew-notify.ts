// 크루에게 개별 알림 — 앱푸시 / 카카오 친구톡 / 문자 (방송 결과 기재 요청 등)

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";
import { normalizePhone, sendFriendTalkBulk } from "@/lib/kakao-friendtalk";
import { loadLocationNames, vendorNotices, type VendorAct, type VendorNoticeMode } from "@/lib/external-activity";
import { smsFailText } from "@/lib/sms-error";

type Admin = ReturnType<typeof createSupabaseAdmin>;
export type CrewNotifyVia = "push" | "kakao" | "sms";
export const CREW_NOTIFY_VIA: CrewNotifyVia[] = ["push", "kakao", "sms"];

export const CREW_HOME_URL = "https://www.modelbeauty.kr/crew"; // 앱은 신뢰 호스트 전체 URL만 연다

export const ADMIN_BROADCAST_URL = "https://www.modelbeauty.kr/admin/external-activities";

export const reportRequestMessage = (title: string) => ({
  title: "방송 결과를 기재해주세요",
  body: `"${title}" 방송 수고하셨어요! 실제 방송 시간·채널별 조회수·특이사항을 기재해주세요.`,
  linkUrl: CREW_HOME_URL,
});

export const upcomingMessage = (title: string, start: string, place: string) => ({
  title: "방송 일정 안내",
  body: `${start} 시작 · ${place} · ${title}`,
  linkUrl: CREW_HOME_URL,
});

/** 크루 → 로그인 계정 → 활성 푸시 토큰 (토큰은 master_user_id, 없으면 auth user id로 저장됨) */
export async function crewPushTokens(admin: Admin, crewIds: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!crewIds.length) return out;
  const { data: crews, error } = await admin.from("live_crews").select("id, auth_user_id").in("id", crewIds).not("auth_user_id", "is", null);
  if (error) throw error;
  const pushIdOf = new Map<string, string>();
  for (const c of crews ?? []) {
    const { data } = await admin.auth.admin.getUserById(c.auth_user_id);
    if (data?.user) pushIdOf.set(c.id, (data.user.user_metadata?.master_user_id as string | undefined) ?? data.user.id);
  }
  if (!pushIdOf.size) return out;
  const { data: rows, error: tErr } = await admin
    .from("push_tokens")
    .select("master_user_id, fcm_token")
    .eq("is_active", true)
    .in("master_user_id", [...new Set(pushIdOf.values())]);
  if (tErr) throw tErr;
  for (const [crewId, pushId] of pushIdOf) {
    out.set(crewId, (rows ?? []).filter((t) => t.master_user_id === pushId).map((t) => t.fcm_token));
  }
  return out;
}

/** 실패한 토큰 정리까지 포함한 푸시 발송. 한 대라도 받으면 true */
export async function pushTokens(admin: Admin, tokens: string[], msg: { title: string; body: string; linkUrl: string }) {
  if (!tokens.length) return false;
  const results = await sendPushToTokens(tokens, msg);
  const dead = results.filter((r) => r.shouldRemove).map((r) => r.token);
  if (dead.length) await admin.from("push_tokens").update({ is_active: false }).in("fcm_token", dead);
  return results.some((r) => r.success);
}

/** 관리자 알림을 받을 토큰: 관리자 계정 + system_settings.broadcast_request_notify({ crew_ids })에 지정한 크루 계정 */
export async function adminPushTokens(admin: Admin): Promise<string[]> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const ids = data.users
    .filter((u) => ["admin", "super_admin"].includes(u.app_metadata?.role))
    .map((u) => (u.user_metadata?.master_user_id as string | undefined) ?? u.id);
  const [tokens, setting] = await Promise.all([
    admin.from("push_tokens").select("fcm_token").eq("is_active", true).in("master_user_id", ids),
    admin.from("system_settings").select("value").eq("key", "broadcast_request_notify").maybeSingle(),
  ]);
  if (tokens.error) throw tokens.error;
  if (setting.error) throw setting.error;
  const extra = await crewPushTokens(admin, setting.data?.value?.crew_ids ?? []);
  return [...new Set([...(tokens.data ?? []).map((t) => t.fcm_token as string), ...[...extra.values()].flat()])];
}

/** 크루 방송 신청이 들어오면 관리자에게 푸시. 실패해도 신청은 유지되도록 예외를 던지지 않는다 */
export async function notifyAdminsOfRequest(admin: Admin, crewName: string, title: string, slot: string) {
  try {
    await pushTokens(admin, await adminPushTokens(admin), {
      title: "새 방송 신청이 있습니다",
      body: `${crewName} · ${slot} · ${title}`,
      linkUrl: ADMIN_BROADCAST_URL,
    });
  } catch (e) {
    console.error("[notifyAdminsOfRequest]", e);
  }
}

/** 문자 발송. 반환: 접수된 건수 */
export async function sendSms(phones: string[], text: string): Promise<number> {
  const apiKey = process.env.SOLAPI_API_KEY;
  const apiSecret = process.env.SOLAPI_API_SECRET;
  const from = process.env.SOLAPI_SENDER_NUMBER;
  if (!apiKey || !apiSecret || !from) throw new Error("문자 발송 설정(SOLAPI_*)이 없습니다.");
  const { SolapiMessageService } = await import("solapi");
  const res = await new SolapiMessageService(apiKey, apiSecret).send(phones.map((to) => ({ to, from, text })));
  return phones.length - (res.failedMessageList?.length ?? 0);
}

/** 문자를 받을 수 있는 휴대폰 번호면 정리해서, 아니면 null */
export const mobileOf = (raw: string | null | undefined) => {
  const phone = normalizePhone(raw ?? "");
  return /^01\d{8,9}$/.test(phone) ? phone : null;
};

export const VENDOR_ACT_COLUMNS = "id, status, vendor_id, crew_label, scheduled_at, ended_at, location_type, location_detail, vendor_notice";
/** sent = 업체에 보낸 문자 수, error = 못 보낸 이유 (둘 다 비면 보낼 내용이 없었음) */
export type VendorNotifyResult = { sent: number; error?: string };

/** 업체 담당자에게 방송 확정·변경·취소 문자. 실패해도 방송 처리는 유지되도록 예외를 던지지 않는다 */
export async function sendVendorNotices(admin: Admin, act: VendorAct & { id: string }, mode: VendorNoticeMode): Promise<VendorNotifyResult> {
  const result: VendorNotifyResult = { sent: 0 };
  const names = await loadLocationNames(admin).catch((e) => console.error("[sendVendorNotices] 장소 이름 조회 실패:", act.id, e));
  if (!names) return { sent: 0, error: "장소 이름을 읽지 못해 업체 문자를 보내지 못했습니다." };
  for (const n of vendorNotices(act, mode, names)) {
    try {
      const { data: vendor, error } = await admin.from("vendors").select("name, contact_phone").eq("id", n.vendor_id).maybeSingle();
      if (error) throw error;
      const phone = mobileOf(vendor?.contact_phone);
      if (!vendor || !phone) {
        result.error = `${vendor?.name ?? "삭제된 업체"}의 담당자 휴대폰 번호가 없어 ${n.kind} 문자를 보내지 못했습니다. 업체 관리에서 번호를 확인해주세요.`;
        continue;
      }
      if (!(await sendSms([phone], `[아임모델 라이브] 방송 ${n.kind} 안내\n브랜드: ${vendor.name}\n${n.text}`))) throw new Error("접수된 문자가 없습니다.");
      result.sent++;
    } catch (e) {
      console.error("[sendVendorNotices]", act.id, n.kind, e);
      result.error = smsFailText(e);
      continue;
    }
    const { error: uErr } = await admin.from("crew_external_activities").update({ vendor_notice: n.notice }).eq("id", act.id);
    if (uErr) console.error("[sendVendorNotices] 안내 기록 실패:", act.id, uErr);
  }
  return result;
}

export async function notifyVendor(admin: Admin, activityId: string, mode: VendorNoticeMode): Promise<VendorNotifyResult> {
  const { data, error } = await admin.from("crew_external_activities").select(VENDOR_ACT_COLUMNS).eq("id", activityId).maybeSingle();
  if (error || !data) {
    console.error("[notifyVendor]", activityId, error);
    return { sent: 0, error: "방송 정보를 읽지 못해 업체 문자를 보내지 못했습니다." };
  }
  return sendVendorNotices(admin, data, mode);
}

/** 크루가 직접 수정·취소한 경우: 업체에 못 알렸으면 관리자에게 푸시로 알린다 */
export async function notifyVendorOfCrewChange(admin: Admin, activityId: string, crewName: string) {
  const { error } = await notifyVendor(admin, activityId, "update");
  if (!error) return;
  try {
    await pushTokens(admin, await adminPushTokens(admin), { title: "업체에 직접 알려주세요", body: `${crewName} 방송 변경·취소: ${error}`, linkUrl: ADMIN_BROADCAST_URL });
  } catch (e) {
    console.error("[notifyVendorOfCrewChange]", e);
  }
}

/**
 * 결제 완료·라이브 주문 접수 시 운영자에게 일반 문자 (친구톡은 대체 문자까지 "(광고)"로 표시되어 쓰지 않는다).
 * 수신번호는 ADMIN_NOTIFY_PHONE 환경변수 — 공개 저장소라 코드에 번호를 적지 않는다.
 * 실패해도 결제 흐름을 막지 않도록 예외를 삼킨다.
 */
export async function notifyAdminPayment(text: string): Promise<void> {
  const phone = normalizePhone(process.env.ADMIN_NOTIFY_PHONE ?? "");
  if (!phone) return;
  try {
    await sendSms([phone], text);
  } catch (err) {
    console.error("[notifyAdminPayment]", err);
  }
}

/** 크루들에게 한 채널로 발송. 반환: 받은 크루 수 / 대상 크루 수 */
export async function notifyCrews(
  admin: Admin,
  crewIds: string[],
  via: CrewNotifyVia,
  msg: { title: string; body: string; linkUrl: string },
): Promise<{ sent: number; total: number }> {
  const total = crewIds.length;
  if (!total) return { sent: 0, total };

  if (via === "push") {
    const tokensOf = await crewPushTokens(admin, crewIds);
    let sent = 0;
    for (const id of crewIds) if (await pushTokens(admin, tokensOf.get(id) ?? [], msg)) sent++;
    return { sent, total };
  }

  const { data: crews, error } = await admin.from("live_crews").select("phone").in("id", crewIds).is("deleted_at", null);
  if (error) throw error;
  const phones = (crews ?? []).map((c) => String(c.phone ?? "").replace(/\D/g, "")).filter((p) => p.length >= 10);
  if (!phones.length) return { sent: 0, total };
  const text = `[아임모델 라이브] ${msg.body}\n${msg.linkUrl}`;

  if (via === "kakao") {
    // 친구톡은 채널을 친구추가한 크루에게만 도착한다. 링크는 본문 대신 버튼으로
    const r = await sendFriendTalkBulk(phones, `[아임모델 라이브]\n${msg.title}\n\n${msg.body}`, {
      name: "크루 화면 열기",
      url: msg.linkUrl,
    });
    return { sent: r.succeeded, total };
  }

  return { sent: await sendSms(phones, text), total };
}
