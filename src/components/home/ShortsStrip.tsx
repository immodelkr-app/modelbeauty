"use client";

// 홈 라이브 숏츠 — 카드를 누르면 홈 위 재생 창에서 바로 재생

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { YoutubeVideo } from "@/lib/youtube";

export default function ShortsStrip({ videos }: { videos: YoutubeVideo[] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState<YoutubeVideo | null>(null);

  // 앱의 뒤로가기가 홈을 벗어나지 않고 재생 창만 닫도록 방문 기록을 한 칸 쌓는다
  const open = (video: YoutubeVideo) => {
    window.history.pushState(null, "");
    setPlaying(video);
  };
  const close = () => window.history.back();

  useEffect(() => {
    if (!playing) return;
    dialogRef.current?.showModal();
    const onPopState = () => setPlaying(null);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [playing]);

  return (
    <>
      <div className="shorts-strip">
        {videos.map((video) => (
          <button key={video.videoId} type="button" className="shorts-card" onClick={() => open(video)}>
            <Image unoptimized src={video.thumbnailUrl} alt="" fill sizes="200px" style={{ objectFit: "cover" }} />
            <span className="shorts-card-play" aria-hidden="true">▶</span>
            <span className="shorts-card-title"><span>{video.title}</span></span>
          </button>
        ))}
      </div>

      {playing && (
        <dialog
          ref={dialogRef}
          className="shorts-dialog"
          aria-label={playing.title}
          onCancel={(e) => { e.preventDefault(); close(); }}
          onClick={(e) => { if (e.target === e.currentTarget) close(); }}
        >
          <button type="button" className="shorts-dialog-close" onClick={close} aria-label="닫기">✕</button>
          <iframe
            src={`https://www.youtube.com/embed/${playing.videoId}?autoplay=1&playsinline=1&rel=0`}
            title={playing.title}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        </dialog>
      )}
    </>
  );
}
