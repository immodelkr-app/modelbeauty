// 홈 히어로 제목 — SVG 글자로 그린다.
// 안드로이드 앱(WebView)은 시스템 글자 크기에 맞춰 HTML 글자를 자동 확대해서 CSS/JS로 폭을 맞춰도 넘쳤다.
// SVG 글자는 그 확대를 받지 않고, textLength로 1·3줄 폭을 정확히 같게 고정할 수 있다.

const W = 100; // viewBox 폭 — 1줄과 3줄이 이 폭을 꽉 채운다
const S = 20.7; // "IM MODEL"이 폭 100에 맞는 글자 크기 (실측 4.83em)
const KO = S * 0.776; // "아임모델 라이브" 크기 (실측 6.33em → 같은 폭)

export default function HeroTitle() {
  return (
    <h1 className="hero-title">
      <span className="sr-only">IM MODEL LIVE 아임모델 라이브</span>
      <svg viewBox={`0 0 ${W} 58`} className="hero-title-svg" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="heroTitleGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e879a0" />
            <stop offset="100%" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        <text x="0" y={S * 0.74} fontSize={S} textLength={W} lengthAdjust="spacingAndGlyphs">IM MODEL</text>
        <text x="0" y={S * 0.74 + S * 0.9} fontSize={S} letterSpacing={-S * 0.04} fill="url(#heroTitleGrad)">LIVE</text>
        <text x="0" y={S * 1.64 + KO * 1.12} fontSize={KO} textLength={W} lengthAdjust="spacingAndGlyphs">아임모델 라이브</text>
      </svg>
    </h1>
  );
}
