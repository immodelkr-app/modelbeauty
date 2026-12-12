// ============================================================
// 관리자 수동 전체 발송 — 카카오 친구톡 + 앱푸시를 한 번에 발송한다.
// 체험단 모집 안내, 라이브 방송 시작 안내 등에서 공용으로 사용.
// 두 채널은 대상 명단이 서로 다르므로(친구톡: im-core-auth 전화번호,
// 앱푸시: push_tokens 테이블) 독립적으로 발송하고 각각 성공/실패를 리턴한다.
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { listMasterMembers } from "@/lib/core-auth";
import { normalizePhone, sendFriendTalkBulk } from "@/lib/kakao-friendtalk";
import { sendPushToTokens } from "@/lib/fcm";

export interface BroadcastNotifyResult {
  friendtalk: { attempted: number; succeeded: number; failed: number; smsFallbackTargets?: number; error?: string };
  push: { targetCount: number; successCount: number; failureCount: number; error?: string };
}

async function fetchAllPhones(): Promise<string[]> {
  const PAGE_SIZE = 500;
  let offset = 0;
  let total = Infinity;
  const phones: string[] = [];

  while (phones.length < total) {
    const { members, total: t } = await listMasterMembers({ limit: PAGE_SIZE, offset });
    total = t;
    if (members.length === 0) break;
    for (const m of members) {
      if (m.phoneNumber) phones.push(m.phoneNumber);
    }
    offset += members.length;
    if (members.length < PAGE_SIZE) break;
  }

  return phones;
}

/** 아임모델 라이브에서 마케팅 문자 수신에 동의한 회원 전화번호 (동의는 이 앱 user_metadata.marketing_sms에만 저장됨) */
async function fetchSmsConsentPhones(): Promise<Set<string>> {
  const admin = createSupabaseAdmin();
  const phones = new Set<string>();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    for (const u of data.users) {
      const meta = u.user_metadata ?? {};
      if (meta.marketing_sms === true && typeof meta.phone === "string") phones.add(normalizePhone(meta.phone));
    }
    if (data.users.length < 1000) break;
  }
  return phones;
}

export async function sendBroadcastNotify(params: {
  pushTitle: string;
  pushBody: string;
  pushLinkUrl: string | null;
  friendTalkText: string;
  // 있으면: 마케팅 문자 동의 회원에게는 친구톡 실패 시 이 문구로 문자 대체 발송 (광고성 문자라 동의자만)
  smsText?: string;
  sentBy: string | null;
}): Promise<BroadcastNotifyResult> {
  const admin = createSupabaseAdmin();

  const friendtalkPromise = (async (): Promise<BroadcastNotifyResult["friendtalk"]> => {
    try {
      const phones = await fetchAllPhones();
      if (!params.smsText) {
        const summary = await sendFriendTalkBulk(phones, params.friendTalkText);
        return { attempted: summary.attempted, succeeded: summary.succeeded, failed: summary.failed };
      }
      const consented = await fetchSmsConsentPhones();
      const rest = phones.filter((p) => !consented.has(normalizePhone(p)));
      const [a, b] = await Promise.all([
        sendFriendTalkBulk([...consented], params.smsText, undefined, true),
        sendFriendTalkBulk(rest, params.friendTalkText),
      ]);
      return {
        attempted: a.attempted + b.attempted,
        succeeded: a.succeeded + b.succeeded,
        failed: a.failed + b.failed,
        smsFallbackTargets: a.attempted,
      };
    } catch (err) {
      console.error("[sendBroadcastNotify] friendtalk error:", err);
      return { attempted: 0, succeeded: 0, failed: 0, error: err instanceof Error ? err.message : "친구톡 발송 실패" };
    }
  })();

  const pushPromise = (async (): Promise<BroadcastNotifyResult["push"]> => {
    try {
      const { data: tokenRows, error: tokenError } = await admin
        .from("push_tokens")
        .select("fcm_token")
        .eq("is_active", true);
      if (tokenError) throw tokenError;

      const tokens = (tokenRows ?? []).map((r) => r.fcm_token);
      let successCount = 0;
      let failureCount = 0;
      const tokensToRemove: string[] = [];

      if (tokens.length > 0) {
        const results = await sendPushToTokens(tokens, {
          title: params.pushTitle,
          body: params.pushBody,
          linkUrl: params.pushLinkUrl,
        });
        for (const r of results) {
          if (r.success) successCount++;
          else {
            failureCount++;
            if (r.shouldRemove) tokensToRemove.push(r.token);
          }
        }
        if (tokensToRemove.length > 0) {
          await admin.from("push_tokens").update({ is_active: false }).in("fcm_token", tokensToRemove);
        }
      }

      await admin.from("push_notifications").insert({
        title: params.pushTitle,
        body: params.pushBody,
        link_url: params.pushLinkUrl,
        target_type: "all",
        target_count: tokens.length,
        success_count: successCount,
        failure_count: failureCount,
        sent_by: params.sentBy,
      });

      return { targetCount: tokens.length, successCount, failureCount };
    } catch (err) {
      console.error("[sendBroadcastNotify] push error:", err);
      return { targetCount: 0, successCount: 0, failureCount: 0, error: err instanceof Error ? err.message : "앱푸시 발송 실패" };
    }
  })();

  const [friendtalk, push] = await Promise.all([friendtalkPromise, pushPromise]);
  return { friendtalk, push };
}
