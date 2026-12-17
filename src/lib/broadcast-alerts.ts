// 방송 시작 1시간 전(크루) · 시작(대표) · 종료(대표+크루) 앱 알림
// 앱 라이브가 있는 방송은 실제 시작·종료 시각, 없으면 등록된 예정 시각 기준. 한 알림은 한 번만 보낸다.

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { adminPushTokens, crewPushTokens, pushTokens, reportRequestMessage, ADMIN_BROADCAST_URL, CREW_HOME_URL } from "@/lib/crew-notify";
import { CONFIRMED_STATUSES, dueAlerts, locationText, matchAppStreams, slotText } from "@/lib/external-activity";

const iso = (ms: number) => new Date(ms).toISOString();

export async function sendBroadcastAlerts() {
  const admin = createSupabaseAdmin();
  const now = Date.now();
  const [acts, streams, streamCrews] = await Promise.all([
    admin
      .from("crew_external_activities")
      .select("id, crew_label, crew_ids, title, status, scheduled_at, ended_at, location_type, location_detail, reported_at, channels:crew_external_activity_channels(platform, live_stream_id)")
      .in("status", CONFIRMED_STATUSES)
      .gte("scheduled_at", iso(now - 26 * 3600_000))
      .lte("scheduled_at", iso(now + 3 * 3600_000)),
    admin.from("live_streams").select("id, title, status, scheduled_at, started_at, ended_at, created_at, viewer_count").order("created_at", { ascending: false }).limit(100),
    admin.from("live_stream_crews").select("stream_id, crew_id"),
  ]);
  const error = acts.error ?? streams.error ?? streamCrews.error;
  if (error) throw error;

  const lives = (streams.data ?? []).map((s) => ({
    ...s,
    start: s.started_at ?? s.scheduled_at ?? s.created_at,
    crew_ids: (streamCrews.data ?? []).filter((c) => c.stream_id === s.id).map((c) => c.crew_id as string),
  }));
  // 방송 id → 앱 라이브 (관리자가 연결한 것 우선, 나머지는 자동 짝짓기)
  const streamOf = new Map<string, (typeof lives)[number]>();
  for (const a of acts.data ?? []) {
    const linked = lives.find((s) => a.channels.some((c) => c.live_stream_id === s.id));
    if (linked) streamOf.set(a.id, linked);
  }
  const linkedIds = new Set([...streamOf.values()].map((s) => s.id));
  const matched = matchAppStreams(lives.filter((s) => !linkedIds.has(s.id)), (acts.data ?? []).map((a) => ({ ...a, hasApp: a.channels.some((c) => c.platform === "modelbeauty") })));
  for (const [streamId, actId] of matched) streamOf.set(actId, lives.find((s) => s.id === streamId)!);
  const used = new Set([...streamOf.values()].map((s) => s.id));

  const units = [
    ...(acts.data ?? []).map((a) => ({
      key: `act:${a.id}`, label: a.crew_label, title: a.title, crew_ids: (a.crew_ids ?? []) as string[], registered: true, reported: !!a.reported_at,
      place: locationText(a.location_type, a.location_detail), slot: { scheduled_at: a.scheduled_at, ended_at: a.ended_at } as { scheduled_at: string; ended_at: string | null } | null, stream: streamOf.get(a.id) ?? null,
    })),
    ...lives.filter((s) => !used.has(s.id)).map((s) => ({
      key: `stream:${s.id}`, label: "앱 라이브", title: s.title, crew_ids: s.crew_ids, registered: false, reported: false,
      place: "", slot: s.scheduled_at ? { scheduled_at: s.scheduled_at as string, ended_at: null } : null, stream: s,
    })),
  ];

  let sent = 0;
  for (const u of units) {
    for (const alert of dueAlerts(u, now)) {
      // 먼저 기록해 선점 → 크론과 즉시 발송이 겹쳐도 한 번만
      const { data: claimed, error: cErr } = await admin.from("broadcast_alerts").upsert({ key: alert.key }, { onConflict: "key", ignoreDuplicates: true }).select("key");
      if (cErr) throw cErr;
      if (!claimed?.length) continue;
      try {
        const toCrew = async (msg: { title: string; body: string; linkUrl: string }) =>
          pushTokens(admin, [...new Set([...(await crewPushTokens(admin, u.crew_ids)).values()].flat())], msg);
        const toAdmin = async (title: string, body: string) => pushTokens(admin, await adminPushTokens(admin), { title, body, linkUrl: ADMIN_BROADCAST_URL });

        if (alert.type === "pre") {
          await toCrew({ title: "곧 방송이 있습니다", body: [`${slotText(u.slot!).split("~")[0]} 시작`, u.place, u.title].filter(Boolean).join(" · "), linkUrl: CREW_HOME_URL });
        } else if (alert.type === "start") {
          await toAdmin(u.stream ? `${u.label} 방송이 시작되었습니다` : `${u.label} 방송 시작 시각입니다`, [u.title, u.place].filter(Boolean).join(" · "));
        } else {
          let body = u.title;
          if (u.stream) {
            const { data: orders, error: oErr } = await admin.from("orders").select("total_amount, shipping_fee").eq("live_stream_id", u.stream.id).eq("payment_status", "paid");
            if (oErr) throw oErr;
            const sales = (orders ?? []).reduce((t, o) => t + Math.max(0, (o.total_amount ?? 0) - (o.shipping_fee ?? 0)), 0);
            const minutes = Math.round((Date.parse(u.stream.ended_at!) - Date.parse(u.stream.started_at!)) / 60_000);
            body = `${minutes}분 방송 · 앱 시청자 ${(u.stream.viewer_count ?? 0).toLocaleString("ko-KR")}명 · 앱 결제 매출 ${sales.toLocaleString("ko-KR")}원`;
          }
          await toAdmin(u.stream ? `${u.label} 방송이 끝났습니다` : `${u.label} 방송 종료 예정 시각입니다`, body);
          if (u.registered && !u.reported) await toCrew(reportRequestMessage(u.title));
        }
        sent++;
      } catch (e) {
        console.error(`[broadcast-alerts] ${alert.key} 발송 실패 — 다음 실행에서 재시도:`, e);
        await admin.from("broadcast_alerts").delete().eq("key", alert.key);
      }
    }
  }
  return { sent };
}

/** 라이브 시작·종료 API에서 응답 후 호출. 알림 실패가 방송 제어에 영향을 주지 않는다 */
export async function sendBroadcastAlertsQuietly() {
  try {
    await sendBroadcastAlerts();
  } catch (e) {
    console.error("[broadcast-alerts]", e);
  }
}
