// ============================================================
// 유튜브 채널(아임모델 라이브) 영상 연동
// 채널에 올린 최신 숏츠를 홈 화면에 자동 노출
// ============================================================

export const YOUTUBE_CHANNEL_ID = "UCxRR2d4fu-sWhFe5rLKqKbg";
// 핸들(@...)은 바뀌면 링크가 깨지므로 바뀌지 않는 채널 ID 주소를 쓴다
export const YOUTUBE_CHANNEL_URL = `https://www.youtube.com/channel/${YOUTUBE_CHANNEL_ID}`;
export const UPLOADS_PLAYLIST_ID = "UU" + YOUTUBE_CHANNEL_ID.slice(2);
// 유튜브가 채널마다 자동으로 만드는 숏츠 전용 재생목록 (공식 문서에는 없는 접두어)
const SHORTS_PLAYLIST_ID = "UUSH" + YOUTUBE_CHANNEL_ID.slice(2);

/** 유튜브 데이터 API 호출 (캐시 없음) */
export async function yt(path: string, params: Record<string, string>, key: string) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
  for (const [k, v] of Object.entries({ ...params, key })) url.searchParams.set(k, v);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`YouTube ${path} ${res.status}: ${await res.text().catch(() => "")}`);
  return res.json();
}

export interface YoutubeVideo {
  videoId: string;
  title: string;
  thumbnailUrl: string;
}

interface PlaylistItemSnippet {
  title?: string;
  resourceId?: { videoId?: string };
  thumbnails?: {
    high?: { url: string };
    medium?: { url: string };
    default?: { url: string };
  };
}

export async function getLatestShorts(limit: number): Promise<YoutubeVideo[]> {
  const apiKey = process.env.YOUTUBE_API_KEY;
  if (!apiKey) return [];

  try {
    const url = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
    url.searchParams.set("part", "snippet");
    url.searchParams.set("playlistId", SHORTS_PLAYLIST_ID);
    url.searchParams.set("maxResults", String(limit));
    url.searchParams.set("key", apiKey);

    const res = await fetch(url.toString(), { next: { revalidate: 3600 } });
    if (!res.ok) {
      console.error("[getLatestShorts] YouTube API 오류:", res.status, await res.text().catch(() => ""));
      return [];
    }
    const data = await res.json();

    return (data.items ?? [])
      .map(({ snippet: s }: { snippet?: PlaylistItemSnippet }) => ({
        videoId: s?.resourceId?.videoId ?? "",
        title: (s?.title ?? "").replace(/#\S+/g, "").trim() || "아임모델 라이브 숏츠",
        thumbnailUrl: s?.thumbnails?.high?.url ?? s?.thumbnails?.medium?.url ?? s?.thumbnails?.default?.url ?? "",
      }))
      .filter((v: YoutubeVideo) => v.videoId && v.thumbnailUrl);
  } catch (err) {
    console.error("[getLatestShorts]", err);
    return [];
  }
}
