"use client";

// 홈 NEXT LIVE 카드의 카운트다운 타일 (라이브 대기화면 LiveRoomClient와 같은 계산)
// 서버 렌더 시각과 브라우저 시각이 달라 hydration이 깨지지 않게, 첫 렌더는 "--"로 두고 마운트 후 채운다.

import { useEffect, useState } from "react";

type Left = { days: number; hours: number; mins: number; secs: number };

function remaining(at: string): Left | null {
  const diff = new Date(at).getTime() - Date.now();
  if (diff <= 0) return null;
  return {
    days: Math.floor(diff / 86400000),
    hours: Math.floor((diff % 86400000) / 3600000),
    mins: Math.floor((diff % 3600000) / 60000),
    secs: Math.floor((diff % 60000) / 1000),
  };
}

const pad = (n: number | undefined) => (n === undefined ? "--" : String(n).padStart(2, "0"));

export default function HeroCountdown({ scheduledAt }: { scheduledAt: string }) {
  const [left, setLeft] = useState<Left | null | undefined>(undefined); // undefined = 아직 마운트 전

  useEffect(() => {
    const tick = () => setLeft(remaining(scheduledAt));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [scheduledAt]);

  if (left === null) return <p className="hero-cd-soon">🔴 곧 방송이 시작됩니다</p>;

  const tiles: [string, string][] = [
    ...(left && left.days > 0 ? [[pad(left.days), "일"] as [string, string]] : []),
    [pad(left?.hours), "시간"],
    [pad(left?.mins), "분"],
    [pad(left?.secs), "초"],
  ];

  return (
    <div className="hero-cd" role="timer" aria-label="방송 시작까지 남은 시간">
      <p className="hero-cd-label">방송 시작까지</p>
      <div className="hero-cd-tiles">
        {tiles.map(([num, unit]) => (
          <div key={unit} className="hero-cd-tile">
            <span className="hero-cd-num">{num}</span>
            <span className="hero-cd-unit">{unit}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
