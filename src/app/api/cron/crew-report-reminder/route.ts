// ============================================================
// GET /api/cron/crew-report-reminder — Supabase pg_cron이 10분마다 호출 (CREW_REMINDER_SECRET 인증)
// 시작 시각 3시간이 지났는데 크루 기재(reported_at)가 없는 예정 방송 → 출연 크루 앱에 푸시 1회.
// 여러 번 호출돼도 report_reminded_at으로 한 방송당 한 번만 보낸다.
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { crewPushTokens, pushTokens, reportRequestMessage } from "@/lib/crew-notify";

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

    const tokensOf = await crewPushTokens(admin, [...new Set<string>(acts.flatMap((a) => a.crew_ids ?? []))]);

    let pushed = 0;
    for (const a of acts) {
      const tokens = [...new Set<string>((a.crew_ids ?? []).flatMap((c: string) => tokensOf.get(c) ?? []))];
      try {
        if (await pushTokens(admin, tokens, reportRequestMessage(a.title))) pushed++;
      } catch (err) {
        console.error(`[crew-report-reminder] ${a.id} 푸시 실패 — 다음 실행에서 재시도:`, err);
        continue;
      }
      // 앱 미설치·계정 미연결도 기록 — 10분마다 다시 시도하지 않게
      await admin.from("crew_external_activities").update({ report_reminded_at: new Date().toISOString() }).eq("id", a.id);
    }

    return Response.json({ success: true, data: { targets: acts.length, pushed } });
  } catch (err: any) {
    console.error("[GET /api/cron/crew-report-reminder] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
