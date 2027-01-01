// 유튜브로 하는 방송: 시작할 때 아임모델 채널에서 지금 방송 중인 영상을 찾아 앱 라이브에 연결한다

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { youtubeId } from "@/lib/external-activity";
import { UPLOADS_PLAYLIST_ID, YOUTUBE_CHANNEL_ID, yt } from "@/lib/youtube";

type Video = { id: string; status?: { embeddable?: boolean }; liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string } };

const onAir = (v: Video) => !!v.liveStreamingDetails?.actualStartTime && !v.liveStreamingDetails.actualEndTime;
/** 지금 방송 중인 영상. 이전 방송을 끄지 않아 여러 개면 가장 최근에 시작한 것 */
export const pickLive = (videos: Video[]) =>
  videos.filter(onAir).sort((a, b) => Date.parse(b.liveStreamingDetails!.actualStartTime!) - Date.parse(a.liveStreamingDetails!.actualStartTime!))[0];

const details = async (ids: string[], key: string): Promise<Video[]> => (ids.length ? ((await yt("videos", { part: "liveStreamingDetails,status", id: ids.join(",") }, key)).items ?? []) : []);

async function findLive(key: string) {
  const list = await yt("playlistItems", { part: "contentDetails", playlistId: UPLOADS_PLAYLIST_ID, maxResults: "15" }, key);
  const found = pickLive(await details((list.items ?? []).map((i: any) => i.contentDetails?.videoId).filter(Boolean), key));
  if (found) return found;
  // 업로드 목록에 아직 안 올라온 경우만 검색 (할당량이 100배라 나중에)
  const search = await yt("search", { part: "id", channelId: YOUTUBE_CHANNEL_ID, eventType: "live", type: "video" }, key);
  return pickLive(await details((search.items ?? []).map((i: any) => i.id?.videoId).filter(Boolean), key));
}

const NOT_FOUND = "아임모델 유튜브 채널에서 방송 중인 영상을 찾지 못했습니다. 유튜브 방송이 전체 공개로 켜졌는지 확인하고 잠시 후 다시 누르거나, 방송 링크를 직접 넣어주세요.";

/**
 * 앱 라이브에 영상 주소가 없으면 유튜브 방송을 찾아 넣는다. 문제가 있으면 안내 문구, 없으면 null.
 * url = 직접 넣은 링크, again = 이미 연결된 영상을 무시하고 다시 찾기 (유튜브 방송이 끊겨 새로 켠 경우)
 */
export async function linkYoutubeLive(admin: ReturnType<typeof createSupabaseAdmin>, streamId: string, { url, again = false }: { url?: string; again?: boolean } = {}): Promise<string | null> {
  const [stream, channel] = await Promise.all([
    admin.from("live_streams").select("stream_url").eq("id", streamId).maybeSingle(),
    admin.from("crew_external_activity_channels").select("activity:crew_external_activities!inner(id, url, channels:crew_external_activity_channels(platform))").eq("live_stream_id", streamId).limit(1).maybeSingle(),
  ]);
  const error = stream.error ?? channel.error;
  if (error) throw error;
  if (stream.data?.stream_url && !url && !again) return null; // 관리자가 정해 둔 주소(AWS 등)를 그대로 쓴다
  const act = channel.data?.activity as unknown as { id: string; url: string | null; channels: { platform: string }[] } | undefined;
  if (!act?.channels.some((c) => c.platform === "youtube")) return null;

  let id = url ? youtubeId(url) : again ? null : youtubeId(act.url);
  if (url && !id) return "유튜브 방송 영상 링크를 넣어주세요. 유튜브 방송에서 [공유] > [링크 복사]를 누르면 됩니다.";
  const key = process.env.YOUTUBE_API_KEY;
  try {
    if (!key) throw new Error("YOUTUBE_API_KEY 없음");
    const video = id ? (await details([id], key))[0] : await findLive(key);
    if (!video) return id ? "영상을 볼 수 없습니다. 유튜브 방송이 비공개인지 확인해주세요." : NOT_FOUND;
    if (!onAir(video)) return "이 유튜브 영상은 지금 방송 중이 아닙니다. 방송을 켠 뒤 다시 누르거나 새 링크를 넣어주세요.";
    if (video.status?.embeddable === false) return "이 영상은 앱에서 재생할 수 없습니다. 유튜브 설정에서 '퍼가기 허용'을 켜주세요.";
    id = video.id;
  } catch (e) {
    console.error("[linkYoutubeLive]", streamId, e);
    if (!id) return NOT_FOUND; // 유튜브 조회가 안 돼도 직접 넣은 링크로는 시작할 수 있게 한다
  }

  const link = `https://www.youtube.com/watch?v=${id}`;
  const { error: sErr } = await admin.from("live_streams").update({ stream_url: link }).eq("id", streamId);
  if (sErr) throw sErr;
  const { error: aErr } = await admin.from("crew_external_activities").update({ url: link }).eq("id", act.id); // 조회수 집계도 같은 영상으로
  if (aErr) throw aErr;
  return null;
}
