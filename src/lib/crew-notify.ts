// 크루에게 개별 알림 — 앱푸시 / 카카오 친구톡 / 문자 (방송 결과 기재 요청 등)

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";
import { normalizePhone, sendFriendTalkBulk } from "@/lib/kakao-friendtalk";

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

/**
 * 결제 완료 시 운영자에게 일반 문자 (친구톡은 대체 문자까지 "(광고)"로 표시되어 쓰지 않는다).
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
