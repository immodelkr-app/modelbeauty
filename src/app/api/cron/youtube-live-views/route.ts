// ============================================================
// GET /api/cron/youtube-live-views — Supabase pg_cron이 매시간 호출 (CREW_REMINDER_SECRET 인증)
// 유튜브 채널로 송출한 최근 방송 ↔ @IM_MODEL_BEAUTY 라이브 영상을 시작 시각으로 자동 매칭하고,
// 매칭된 영상의 누적 조회수를 방송 후 7일간 계속 갱신한다. (매출은 API로 알 수 없어 수동 입력 유지)
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { CONFIRMED_STATUSES } from "@/lib/external-activity";
import { UPLOADS_PLAYLIST_ID } from "@/lib/youtube";

const MATCH_WINDOW_MS = 2 * 3600_000; // 방송 시작 시각 ±2시간 안에 시작한 라이브만 같은 방송으로 본다
const KEEP_UPDATING_DAYS = 7;

type LiveVideo = { id: string; start: number; views: number };

async function yt(path: string, params: Record<string, string>, key: string) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries({ ...params, key })) url.searchParams.set(k, v);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`YouTube ${path} ${res.status}: ${await res.text().catch(() => "")}`);
  return res.json();
}

export async function GET(request: Request) {
  const secret = process.env.CREW_REMINDER_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return Response.json({ success: false, error: "YOUTUBE_API_KEY 없음" }, { status: 500 });

  try {
    const admin = createSupabaseAdmin();
    const now = Date.now();
    const { data: rows, error } = await admin
      .from("crew_external_activity_channels")
      .select("id, youtube_video_id, activity:crew_external_activities!inner(id, scheduled_at, status, url)")
      .eq("platform", "youtube")
      .in("activity.status", CONFIRMED_STATUSES)
      .lte("activity.scheduled_at", new Date(now).toISOString())
      .gte("activity.scheduled_at", new Date(now - KEEP_UPDATING_DAYS * 86400_000).toISOString());
    if (error) throw error;
    if (!rows?.length) return Response.json({ success: true, data: { targets: 0 } });

    // 최근 업로드 50개 중 라이브였던 영상 (할당량: 호출당 2유닛)
    const list = await yt("playlistItems", { part: "contentDetails", playlistId: UPLOADS_PLAYLIST_ID, maxResults: "50" }, key);
    const ids: string[] = (list.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean);
    const vids = ids.length ? await yt("videos", { part: "liveStreamingDetails,statistics", id: ids.join(",") }, key) : { items: [] };
    const lives: LiveVideo[] = (vids.items ?? [])
      .filter((v: any) => v.liveStreamingDetails?.actualStartTime)
      .map((v: any) => ({ id: v.id, start: Date.parse(v.liveStreamingDetails.actualStartTime), views: Number(v.statistics?.viewCount ?? 0) }));

    const claimed = new Set(rows.map((r) => r.youtube_video_id).filter(Boolean));
    let updated = 0;
    for (const r of rows) {
      const act = r.activity as unknown as { id: string; scheduled_at: string; url: string | null };
      let video = r.youtube_video_id ? lives.find((v) => v.id === r.youtube_video_id) : undefined;
      if (!r.youtube_video_id) {
        const start = Date.parse(act.scheduled_at);
        video = lives
          .filter((v) => !claimed.has(v.id) && Math.abs(v.start - start) <= MATCH_WINDOW_MS)
          .sort((a, b) => Math.abs(a.start - start) - Math.abs(b.start - start))[0];
        if (video) claimed.add(video.id);
      }
      if (!video) continue;

      const { error: uErr } = await admin
        .from("crew_external_activity_channels")
        .update({ views: video.views, youtube_video_id: video.id })
        .eq("id", r.id);
      if (uErr) throw uErr;
      if (!act.url) {
        await admin.from("crew_external_activities").update({ url: `https://www.youtube.com/watch?v=${video.id}` }).eq("id", act.id);
      }
      updated++;
    }
    return Response.json({ success: true, data: { targets: rows.length, lives: lives.length, updated } });
  } catch (err: any) {
    console.error("[GET /api/cron/youtube-live-views] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
