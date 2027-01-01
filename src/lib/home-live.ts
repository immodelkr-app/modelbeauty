// 메인 방송 배너에 올릴 방송: 방송 중 먼저, 그다음 가까운 예정 순으로 최대 5개

import type { createSupabaseAdmin } from "@/lib/supabase/server";

export type LiveSlide = {
  id: string; title: string; name: string; isLive: boolean; scheduledAt: string | null;
  photoUrl: string | null; coverUrl: string | null; streamUrl: string | null;
};
type Row = {
  id: string; title: string; streamer_name: string | null; status: string; scheduled_at: string | null; cover_image_url: string | null; stream_url: string | null;
  live_stream_crews: { live_crews: { nickname: string; photo_url: string | null } | null }[];
};

const LATE_MS = 2 * 3600_000; // 시작이 늦어져도 예정 시각 2시간 뒤까지는 배너에 남긴다

export function toSlides(rows: Row[]): LiveSlide[] {
  const at = (r: Row) => (r.status === "live" ? 0 : Date.parse(r.scheduled_at ?? ""));
  return [...rows].sort((a, b) => at(a) - at(b)).slice(0, 5).map((r) => {
    const crew = r.live_stream_crews[0]?.live_crews;
    return {
      id: r.id, title: r.title, name: r.streamer_name || crew?.nickname || "아임모델 라이브", isLive: r.status === "live", scheduledAt: r.scheduled_at,
      photoUrl: crew?.photo_url ?? null, coverUrl: r.cover_image_url, streamUrl: r.status === "live" ? r.stream_url : null,
    };
  });
}

/** 크루 표는 비공개라 서비스 롤로 읽고, 공개해도 되는 이름·사진만 꺼낸다. 실패하면 기본 배너가 보이도록 빈 목록 */
export async function loadLiveSlides(admin: ReturnType<typeof createSupabaseAdmin>): Promise<LiveSlide[]> {
  const { data, error } = await admin
    .from("live_streams")
    .select("id, title, streamer_name, status, scheduled_at, cover_image_url, stream_url, live_stream_crews(live_crews(nickname, photo_url))")
    .or(`status.eq.live,and(status.eq.upcoming,scheduled_at.gte.${new Date(Date.now() - LATE_MS).toISOString()})`)
    .order("scheduled_at")
    .limit(20);
  if (error) {
    console.error("[loadLiveSlides]", error);
    return [];
  }
  return toSlides(data as unknown as Row[]);
}
