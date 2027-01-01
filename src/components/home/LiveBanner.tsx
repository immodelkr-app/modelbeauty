"use client";

// 메인 방송 배너 — 방송 중이면 실제 화면, 예정이면 썸네일(없으면 크루 사진을 크게)과 알림 신청. 여러 개면 옆으로 넘긴다

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import HeroCountdown from "@/components/home/HeroCountdown";
import HeroTitle from "@/components/home/HeroTitle";
import { youtubeId } from "@/lib/external-activity";
import type { LiveSlide } from "@/lib/home-live";
import { useAuthStore } from "@/store/auth.store";

const KST = { timeZone: "Asia/Seoul" } as const;
const whenText = (iso: string) => {
  const d = new Date(iso);
  return `${d.toLocaleDateString("ko-KR", { ...KST, month: "long", day: "numeric", weekday: "short" })} ${d.toLocaleTimeString("ko-KR", { ...KST, hour: "numeric", minute: "2-digit" })}`;
};

function LiveVideo({ src, onFail }: { src: string; onFail: (v: boolean) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    let stop = () => {};
    let gone = false;
    const play = () => video.play().catch(() => {}); // 자동 재생이 막혀도 첫 화면은 보인다
    import("hls.js")
      .then(({ default: Hls }) => {
        if (gone) return;
        if (Hls.isSupported()) {
          const hls = new Hls();
          stop = () => hls.destroy();
          hls.loadSource(src);
          hls.attachMedia(video);
          hls.on(Hls.Events.MANIFEST_PARSED, play);
          hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) onFail(true); });
        } else {
          video.src = src; // 아이폰 사파리는 바로 재생
          play();
        }
      })
      .catch(() => onFail(true));
    return () => { gone = true; stop(); };
  }, [src, onFail]);
  return <video ref={ref} muted autoPlay playsInline onError={() => onFail(true)} className="lb-media" />;
}

function AlertButton({ id }: { id: string }) {
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isLoggedIn) return;
    fetch(`/api/live/${id}/subscribe`).then((r) => r.json()).then((r) => r.success && setOn(r.data.isSubscribed)).catch(() => {});
  }, [id, isLoggedIn]);

  const toggle = async () => {
    if (!isLoggedIn) {
      window.location.href = `/login?redirect=/live/${id}`;
      return;
    }
    setBusy(true);
    try {
      const r = await (await fetch(`/api/live/${id}/subscribe`, { method: on ? "DELETE" : "POST" })).json();
      if (r.success) setOn(!on);
      else alert("알림 신청을 처리하지 못했습니다. 다시 시도해주세요.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setBusy(false);
    }
  };
  return <button type="button" className={`lb-cta${on ? " lb-cta--on" : ""}`} onClick={toggle} disabled={busy} aria-pressed={on}>{on ? "✅ 알림 신청 완료" : "🔔 방송 알림 신청"}</button>;
}

function Slide({ s, first }: { s: LiveSlide; first: boolean }) {
  const [failed, setFailed] = useState(false);
  const href = `/live/${s.id}`;
  const video = s.isLive && !failed && s.streamUrl?.includes(".m3u8") ? s.streamUrl : null;
  const yt = s.isLive ? youtubeId(s.streamUrl) : null;
  const wide = !!(video || yt || s.coverUrl);
  return (
    <article className={`lb-slide${wide ? "" : " lb-slide--photo"}`} aria-label={`${s.name} ${s.title}`}>
      <div className="lb-head">
        {wide && s.photoUrl && <Image src={s.photoUrl} alt="" width={72} height={72} className="lb-avatar" />}
        <div style={{ minWidth: 0 }}>
          <p className="lb-name">{s.name}{s.isLive && <span className="lb-onair">● ON AIR</span>}</p>
          {!s.isLive && s.scheduledAt && <p className="lb-when">{whenText(s.scheduledAt)}</p>}
        </div>
      </div>
      <Link href={href} className="lb-visual" aria-label={`${s.title} 방송 페이지로 이동`}>
        {video ? <LiveVideo src={video} onFail={setFailed} />
          : yt ? <iframe src={`https://www.youtube.com/embed/${yt}?autoplay=1&mute=1&playsinline=1&controls=0&rel=0`} title={s.title} allow="autoplay; encrypted-media" tabIndex={-1} className="lb-yt" />
          : s.coverUrl ? <Image src={s.coverUrl} alt="" fill sizes="(max-width: 1023px) 80vw, 384px" className="lb-media" priority={first} />
          : s.photoUrl ? <Image src={s.photoUrl} alt={`${s.name} 사진`} fill sizes="(max-width: 1023px) 70vw, 384px" className="lb-media" priority={first} />
          : <HeroTitle />}
      </Link>
      <div className="lb-info">
        <h2 className="lb-title"><Link href={href}>{s.title}</Link></h2>
        {s.isLive ? <Link href={href} className="lb-cta lb-cta--live">🔴 방송 보러가기</Link> : (
          <>
            {s.scheduledAt && <HeroCountdown scheduledAt={s.scheduledAt} />}
            <AlertButton id={s.id} />
          </>
        )}
      </div>
    </article>
  );
}

export default function LiveBanner({ slides }: { slides: LiveSlide[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const many = slides.length > 1;
  const go = (i: number) => {
    const el = track.current?.children[i] as HTMLElement | undefined;
    if (el && track.current) track.current.scrollTo({ left: el.offsetLeft - track.current.offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const onScroll = () => {
    const t = track.current;
    if (!t) return;
    const end = t.scrollLeft + t.clientWidth >= t.scrollWidth - 4;
    setNow(end ? slides.length - 1 : Math.round(t.scrollLeft / ((t.scrollWidth - t.clientWidth) / (slides.length - 1) || 1)));
  };
  return (
    <div className="lb">
      <div ref={track} className={`lb-track${many ? " lb-track--many" : ""}`} onScroll={many ? onScroll : undefined}>
        {slides.map((s, i) => <Slide key={s.id} s={s} first={i === 0} />)}
      </div>
      <div className="lb-nav">
        {many && (
          <>
            <button type="button" className="lb-arrow" onClick={() => go(now - 1)} disabled={now === 0} aria-label="이전 방송">‹</button>
            <span className="lb-count" aria-live="polite">{now + 1} / {slides.length}</span>
            <button type="button" className="lb-arrow" onClick={() => go(now + 1)} disabled={now === slides.length - 1} aria-label="다음 방송">›</button>
          </>
        )}
        <Link href="/live" className="lb-all">편성표 전체 보기 ›</Link>
      </div>
    </div>
  );
}
