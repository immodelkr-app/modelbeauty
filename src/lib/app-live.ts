// 크루 방송 신청 ↔ 앱 라이브(live_streams) 자동 연결: 승인하면 만들고, 일정이 바뀌면 맞춘다

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { crewSlug, liveHost } from "@/lib/live-form-orders";

type Admin = ReturnType<typeof createSupabaseAdmin>;

/** 아직 시작 전인 연결된 앱 라이브에 바뀐 내용을 반영 */
export async function syncAppLive(admin: Admin, activityId: string, values: { title?: string; scheduled_at?: string; cover_image_url?: string | null; status?: "ended" }) {
  const { data: ch, error } = await admin.from("crew_external_activity_channels").select("live_stream_id").eq("activity_id", activityId).eq("platform", "modelbeauty").maybeSingle();
  if (error) throw error;
  if (!ch?.live_stream_id) return false;
  const { error: uErr } = await admin.from("live_streams").update(values).eq("id", ch.live_stream_id).eq("status", "upcoming");
  if (uErr) throw uErr;
  return true;
}

/** 승인된 방송에 "아임모델 라이브 앱" 채널이 있으면 앱 라이브를 만들어 연결한다. 이미 있으면 내용만 맞춘다 */
export async function ensureAppLive(admin: Admin, activityId: string): Promise<"none" | "ready"> {
  const { data: act, error } = await admin
    .from("crew_external_activities")
    .select("title, crew_label, crew_ids, scheduled_at, cover_image_url, channels:crew_external_activity_channels(platform, live_stream_id)")
    .eq("id", activityId)
    .single();
  if (error) throw error;
  if (!act.channels.some((c) => c.platform === "modelbeauty")) return "none";
  const values = { title: act.title as string, scheduled_at: act.scheduled_at as string, ...(act.cover_image_url ? { cover_image_url: act.cover_image_url as string } : {}) };
  if (await syncAppLive(admin, activityId, values)) return "ready";

  const crewIds = (act.crew_ids ?? []) as string[];
  // 관리자가 미리 만들어 둔 같은 크루의 라이브(시작 시각 2시간 이내)가 있으면 새로 만들지 않고 연결
  const at = Date.parse(act.scheduled_at);
  const { data: made, error: mErr } = await admin
    .from("live_streams")
    .select("id, live_stream_crews!inner(crew_id)")
    .in("live_stream_crews.crew_id", crewIds)
    .in("status", ["upcoming", "live"])
    .gte("scheduled_at", new Date(at - 2 * 3600_000).toISOString())
    .lte("scheduled_at", new Date(at + 2 * 3600_000).toISOString())
    .limit(1);
  if (mErr) throw mErr;
  const link = async (streamId: string) => {
    const { error: lErr } = await admin.from("crew_external_activity_channels").update({ live_stream_id: streamId }).eq("activity_id", activityId).eq("platform", "modelbeauty");
    if (lErr) throw lErr;
  };
  if (made.length) {
    await link(made[0].id);
    return "ready";
  }

  // 송출 채널은 크루 고정 채널 (공동 방송은 대표 크루 채널)
  const hostId = liveHost(crewIds);
  const { data: host, error: hErr } = await admin.from("live_crews").select("id, nickname, ivs_playback_url, default_commission_rate").eq("id", hostId).single();
  if (hErr) throw hErr;
  // 유튜브 방송은 주소를 비워 두고, 시작할 때 linkYoutubeLive가 채운다
  const youtube = act.channels.some((c) => c.platform === "youtube");
  if (!youtube && !host.ivs_playback_url) throw new Error("크루 송출 채널이 없습니다.");
  const { data: stream, error: sErr } = await admin
    .from("live_streams")
    .insert({
      ...values,
      status: "upcoming",
      streamer_name: crewIds.length > 1 ? act.crew_label.replace(/\s*라이브$/, "") : host.nickname,
      stream_url: youtube ? null : host.ivs_playback_url,
      order_form_url: `https://www.modelbeauty.kr/live-order/${crewSlug(crewIds)}`,
    })
    .select("id")
    .single();
  if (sErr) throw sErr;
  try {
    const { error: cErr } = await admin.from("live_stream_crews").insert({ stream_id: stream.id, crew_id: host.id, commission_rate: host.default_commission_rate ?? 0 });
    if (cErr) throw cErr;
    await link(stream.id);
  } catch (e) {
    await admin.from("live_streams").delete().eq("id", stream.id); // 방금 만든 반쪽 라이브를 남기지 않음
    throw e;
  }
  return "ready";
}
