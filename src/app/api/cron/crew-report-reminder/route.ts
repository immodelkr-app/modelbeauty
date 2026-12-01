// ============================================================
// GET /api/cron/crew-report-reminder — Supabase pg_cron이 10분마다 호출 (CREW_REMINDER_SECRET 인증)
// 시작 시각 3시간이 지났는데 크루 기재(reported_at)가 없는 예정 방송 → 출연 크루 앱에 푸시 1회.
// 여러 번 호출돼도 report_reminded_at으로 한 방송당 한 번만 보낸다.
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";

const REMIND_AFTER_H = 3;
const GIVE_UP_AFTER_H = 48; // 오래된 미기재 방송에는 새로 알림을 보내지 않음

export async function GET(request: Request) {
  const secret = process.env.CREW_REMINDER_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  try {
    const admin = createSupabaseAdmin();
    const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
    const { data: acts, error } = await admin
      .from("crew_external_activities")
      .select("id, title, crew_ids")
      .eq("status", "scheduled")
      .is("reported_at", null)
      .is("report_reminded_at", null)
      .lte("scheduled_at", hoursAgo(REMIND_AFTER_H))
      .gt("scheduled_at", hoursAgo(GIVE_UP_AFTER_H))
      .limit(100);
    if (error) throw error;
    if (!acts?.length) return Response.json({ success: true, data: { targets: 0 } });

    // 크루 → 로그인 계정 → 푸시 토큰 (토큰은 master_user_id, 없으면 auth user id로 저장됨)
    const crewIds = [...new Set(acts.flatMap((a) => a.crew_ids ?? []))];
    const { data: crews, error: cErr } = await admin.from("live_crews").select("id, auth_user_id").in("id", crewIds).not("auth_user_id", "is", null);
    if (cErr) throw cErr;
    const pushIdOf = new Map<string, string>();
    for (const c of crews ?? []) {
      const { data } = await admin.auth.admin.getUserById(c.auth_user_id);
      if (data?.user) pushIdOf.set(c.id, (data.user.user_metadata?.master_user_id as string | undefined) ?? data.user.id);
    }
    const { data: tokenRows, error: tErr } = pushIdOf.size
      ? await admin.from("push_tokens").select("master_user_id, fcm_token").eq("is_active", true).in("master_user_id", [...new Set(pushIdOf.values())])
      : { data: [], error: null };
    if (tErr) throw tErr;

    let pushed = 0;
    const dead: string[] = [];
    for (const a of acts) {
      const ids = new Set((a.crew_ids ?? []).map((c: string) => pushIdOf.get(c)).filter(Boolean));
      const tokens = (tokenRows ?? []).filter((t) => ids.has(t.master_user_id)).map((t) => t.fcm_token);
      if (tokens.length) {
        try {
          const results = await sendPushToTokens(tokens, {
            title: "방송 결과를 기재해주세요",
            body: `"${a.title}" 방송 수고하셨어요! 실제 방송 시간·채널별 조회수·특이사항을 기재해주세요.`,
            linkUrl: "https://www.modelbeauty.kr/crew", // 앱은 신뢰 호스트 전체 URL만 연다
          });
          if (results.some((r) => r.success)) pushed++;
          dead.push(...results.filter((r) => r.shouldRemove).map((r) => r.token));
        } catch (err) {
          console.error(`[crew-report-reminder] ${a.id} 푸시 실패 — 다음 실행에서 재시도:`, err);
          continue;
        }
      }
      // 앱 미설치·계정 미연결도 기록 — 10분마다 다시 시도하지 않게
      await admin.from("crew_external_activities").update({ report_reminded_at: new Date().toISOString() }).eq("id", a.id);
    }
    if (dead.length) await admin.from("push_tokens").update({ is_active: false }).in("fcm_token", dead);

    return Response.json({ success: true, data: { targets: acts.length, pushed } });
  } catch (err: any) {
    console.error("[GET /api/cron/crew-report-reminder] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
