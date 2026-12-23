// ============================================================
// GET /api/cron/youtube-live-views — Supabase pg_cron이 매시간 호출 (CREW_REMINDER_SECRET 인증)
// 유튜브 채널로 송출한 최근 방송 ↔ @IM_MODEL_BEAUTY 라이브 영상을 시작 시각으로 자동 매칭하고,
// 방송 링크에 유튜브 영상을 넣었으면 어느 계정이든 그 영상을 쓴다.
// 연결된 영상의 누적 조회수를 방송 후 7일간 계속 갱신한다. (매출은 API로 알 수 없어 수동 입력 유지)
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { CONFIRMED_STATUSES, youtubeId } from "@/lib/external-activity";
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

    // 방송 링크의 영상이 우선. 링크를 지웠으면 처음부터 다시 찾는다
    const idOf = (r: (typeof rows)[number]): string | null => {
      const { url } = r.activity as unknown as { url: string | null };
      return youtubeId(url) ?? (url ? r.youtube_video_id : null);
    };
    const claimed = new Set(rows.map(idOf).filter((v): v is string => !!v));
    const viewsOf = new Map(lives.map((v) => [v.id, v.views]));
    const others = [...claimed].filter((id) => !viewsOf.has(id));
    for (let i = 0; i < others.length; i += 50) {
      const found = await yt("videos", { part: "statistics", id: others.slice(i, i + 50).join(",") }, key);
      for (const v of found.items ?? []) if (v.statistics?.viewCount != null) viewsOf.set(v.id, Number(v.statistics.viewCount)); // 비공개·조회수 숨김이면 직접 입력한 값 유지
    }
    let updated = 0;
    for (const r of rows) {
      const act = r.activity as unknown as { id: string; scheduled_at: string; url: string | null };
      let id = idOf(r);
      if (!id) {
        const start = Date.parse(act.scheduled_at);
        id = lives
          .filter((v) => !claimed.has(v.id) && Math.abs(v.start - start) <= MATCH_WINDOW_MS)
          .sort((a, b) => Math.abs(a.start - start) - Math.abs(b.start - start))[0]?.id ?? null;
        if (id) claimed.add(id);
      }
      const views = id ? viewsOf.get(id) : undefined;
      if (!id || views === undefined) continue;

      const { error: uErr } = await admin
        .from("crew_external_activity_channels")
        .update({ views, youtube_video_id: id })
        .eq("id", r.id);
      if (uErr) throw uErr;
      if (!act.url) {
        await admin.from("crew_external_activities").update({ url: `https://www.youtube.com/watch?v=${id}` }).eq("id", act.id).is("url", null);
      }
      updated++;
    }
    return Response.json({ success: true, data: { targets: rows.length, lives: lives.length, updated } });
  } catch (err: any) {
    console.error("[GET /api/cron/youtube-live-views] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
