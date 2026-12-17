// GET /api/cron/broadcast-alerts — Supabase pg_cron이 10분마다 호출 (CREW_REMINDER_SECRET 인증)
// 방송 1시간 전·시작·종료 앱 알림. 여러 번 호출돼도 broadcast_alerts 기록으로 한 번만 보낸다.

import { sendBroadcastAlerts } from "@/lib/broadcast-alerts";

export async function GET(request: Request) {
  const secret = process.env.CREW_REMINDER_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json({ success: true, data: await sendBroadcastAlerts() });
  } catch (err) {
    console.error("[GET /api/cron/broadcast-alerts]", err);
    return Response.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
