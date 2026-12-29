// 앱 라이브 시작(대표) · 종료(대표+크루) 앱 알림. 관리자가 시작·종료를 눌렀을 때만 보낸다.
// 예정 시각 기준 자동 발송은 하지 않는다. 한 알림은 한 번만 보낸다.

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { adminPushTokens, crewPushTokens, pushTokens, reportRequestMessage, ADMIN_BROADCAST_URL } from "@/lib/crew-notify";
import { signMocaTicket } from "@/lib/moca-ticket";
import { CONFIRMED_STATUSES, dueAlerts, hasAppResult, loadLocationNames, locationText, matchAppStreams } from "@/lib/external-activity";

const iso = (ms: number) => new Date(ms).toISOString();

export async function sendBroadcastAlerts() {
  const admin = createSupabaseAdmin();
  const now = Date.now();
  const [acts, streams, streamCrews, locationNames] = await Promise.all([
    admin
      .from("crew_external_activities")
      .select("id, crew_label, crew_ids, title, status, scheduled_at, ended_at, location_type, location_detail, reported_at, channels:crew_external_activity_channels(platform, live_stream_id, sales, views)")
      .in("status", CONFIRMED_STATUSES)
      .gte("scheduled_at", iso(now - 26 * 3600_000))
      .lte("scheduled_at", iso(now + 3 * 3600_000)),
    admin.from("live_streams").select("id, title, status, scheduled_at, started_at, ended_at, created_at, viewer_count").order("created_at", { ascending: false }).limit(100),
    admin.from("live_stream_crews").select("stream_id, crew_id"),
    loadLocationNames(admin),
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
  const matched = matchAppStreams(lives.filter((s) => !linkedIds.has(s.id)), (acts.data ?? []).map((a) => ({ ...a, hasApp: hasAppResult(a.channels) })));
  for (const [streamId, actId] of matched) streamOf.set(actId, lives.find((s) => s.id === streamId)!);
  const used = new Set([...streamOf.values()].map((s) => s.id));

  const units = [
    ...(acts.data ?? []).flatMap((a) => {
      const stream = streamOf.get(a.id);
      return stream ? [{
        key: `act:${a.id}`, label: a.crew_label, title: a.title, crew_ids: (a.crew_ids ?? []) as string[], registered: true, reported: !!a.reported_at,
        place: locationText(a.location_type, a.location_detail, locationNames), stream,
      }] : [];
    }),
    ...lives.filter((s) => !used.has(s.id)).map((s) => ({
      key: `stream:${s.id}`, label: "앱 라이브", title: s.title, crew_ids: s.crew_ids, registered: false, reported: false, place: "", stream: s,
    })),
  ];

  let sent = 0;
  for (const u of units) {
    for (const alert of dueAlerts(u, now)) {
      // 먼저 기록해 선점 → 버튼이 연달아 눌려도 한 번만
      const { data: claimed, error: cErr } = await admin.from("broadcast_alerts").upsert({ key: alert.key }, { onConflict: "key", ignoreDuplicates: true }).select("key");
      if (cErr) throw cErr;
      if (!claimed?.length) continue;
      try {
        const toCrew = async (msg: { title: string; body: string; linkUrl: string }) =>
          pushTokens(admin, [...new Set([...(await crewPushTokens(admin, u.crew_ids)).values()].flat())], msg);
        const toAdmin = async (title: string, body: string) => pushTokens(admin, await adminPushTokens(admin), { title, body, linkUrl: ADMIN_BROADCAST_URL });

        if (alert.type === "start") {
          await toAdmin(`${u.label} 방송이 시작되었습니다`, [u.title, u.place].filter(Boolean).join(" · "));
        } else {
          const { data: orders, error: oErr } = await admin.from("orders").select("total_amount, shipping_fee").eq("live_stream_id", u.stream.id).eq("payment_status", "paid");
          if (oErr) throw oErr;
          const sales = (orders ?? []).reduce((t, o) => t + Math.max(0, (o.total_amount ?? 0) - (o.shipping_fee ?? 0)), 0);
          const minutes = Math.round((Date.parse(u.stream.ended_at!) - Date.parse(u.stream.started_at!)) / 60_000);
          await toAdmin(`${u.label} 방송이 끝났습니다`, `${minutes}분 방송 · 앱 시청자 ${(u.stream.viewer_count ?? 0).toLocaleString("ko-KR")}명 · 앱 결제 매출 ${sales.toLocaleString("ko-KR")}원`);
          if (u.registered && !u.reported) await toCrew(reportRequestMessage(u.title));
        }
        sent++;
      } catch (e) {
        console.error(`[broadcast-alerts] ${alert.key} 발송 실패:`, e);
        await admin.from("broadcast_alerts").delete().eq("key", alert.key);
      }
    }
  }
  return { sent };
}

/** 방송 시작 알림을 신청한 회원에게만 푸시 (아임모델 라이브 신청자 → 이 앱, 모카 신청자 → 모카앱). 한 방송당 한 번만 */
async function notifySubscribers(streamId: string) {
  const admin = createSupabaseAdmin();
  const [stream, app, moca] = await Promise.all([
    admin.from("live_streams").select("title, streamer_name").eq("id", streamId).single(),
    admin.from("live_stream_subscriptions").select("master_user_id").eq("stream_id", streamId),
    admin.from("live_stream_moca_subscriptions").select("nickname").eq("stream_id", streamId),
  ]);
  const error = stream.error ?? app.error ?? moca.error;
  if (error) throw error;
  if (!app.data!.length && !moca.data!.length) return;

  const { data: claimed, error: cErr } = await admin.from("broadcast_alerts").upsert({ key: `subscribers:${streamId}` }, { onConflict: "key", ignoreDuplicates: true }).select("key");
  if (cErr) throw cErr;
  if (!claimed?.length) return;

  const title = `🔴 ${stream.data!.streamer_name || "아임모델"} 라이브가 시작됐어요!`;
  const body = stream.data!.title as string;

  const toApp = async () => {
    if (!app.data!.length) return;
    // shortcut: 신청자 id를 한 번에 조회, 한 방송 신청자가 수백 명을 넘으면 나눠서 조회
    const { data, error: tErr } = await admin.from("push_tokens").select("fcm_token").eq("is_active", true).in("master_user_id", app.data!.map((s) => s.master_user_id));
    if (tErr) throw tErr;
    await pushTokens(admin, data.map((t) => t.fcm_token), { title, body, linkUrl: `https://www.modelbeauty.kr/live/${streamId}` });
  };
  const toMoca = async () => {
    if (!moca.data!.length) return;
    const res = await fetch("https://immoca.kr/api/live-alert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket: signMocaTicket({ kind: "live-start", title, body, nicknames: moca.data!.map((s) => s.nickname) }) }),
    });
    if (!res.ok) throw new Error(`모카 푸시 요청 실패: ${res.status}`);
  };
  // 한쪽이 실패해도 다른 앱 신청자는 받는다
  for (const r of await Promise.allSettled([toApp(), toMoca()])) if (r.status === "rejected") console.error("[notifySubscribers]", r.reason);
}

/** 방송이 시작된 직후(응답 후) 호출 */
export async function notifySubscribersQuietly(streamId: string) {
  try {
    await notifySubscribers(streamId);
  } catch (e) {
    console.error("[notifySubscribers]", e);
  }
}

/** 라이브 시작·종료 API에서 응답 후 호출. 알림 실패가 방송 제어에 영향을 주지 않는다 */
export async function sendBroadcastAlertsQuietly() {
  try {
    await sendBroadcastAlerts();
  } catch (e) {
    console.error("[broadcast-alerts]", e);
  }
}
