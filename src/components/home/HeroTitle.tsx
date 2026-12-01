"use client";

// 홈 히어로 제목 — 줄마다 실제 렌더 폭을 재서 제목 칸 폭에 맞춘다.
// CSS(cqi)만으로는 안드로이드 시스템 글자 크기 확대(WebView textZoom)와 기기별 한글 폰트 차이를 못 막아서 JS로 보정.

import { useLayoutEffect, useRef } from "react";

const FILL = 0.98; // 칸 폭 대비 줄 폭 상한 (PC에서는 CSS 최대 크기가 먼저 걸린다)

export default function HeroTitle() {
  const ref = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const h = ref.current;
    if (!h) return;
    const fit = () => {
      const [l1, l2, l3] = Array.from(h.children) as HTMLElement[];
      for (const el of [l1, l2, l3]) el.style.fontSize = "";
      // 1줄(IM MODEL): 칸보다 넓을 때만 줄임. 2줄(LIVE)은 같은 크기. 3줄(한글)은 1줄과 같은 폭으로.
      const shrink = Math.min(1, (h.clientWidth * FILL) / l1.scrollWidth);
      const base = parseFloat(getComputedStyle(l1).fontSize) * shrink;
      l1.style.fontSize = l2.style.fontSize = `${base}px`;
      l3.style.fontSize = `${parseFloat(getComputedStyle(l3).fontSize) * (l1.scrollWidth / l3.scrollWidth)}px`;
    };
    fit();
    document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(h);
    return () => ro.disconnect();
  }, []);

  return (
    <h1 className="hero-title" ref={ref}>
      <span className="hero-title-line">IM MODEL</span>
      <span className="hero-title-line hero-title-accent">LIVE</span>
      <span className="hero-title-line hero-title-ko">아임모델 라이브</span>
    </h1>
  );
}
