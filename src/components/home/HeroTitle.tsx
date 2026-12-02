// 홈 히어로 제목 — SVG 글자로 그린다.
// 안드로이드 앱(WebView)은 시스템 글자 크기에 맞춰 HTML 글자를 자동 확대해서 CSS/JS로 폭을 맞춰도 넘쳤다.
// SVG 글자는 그 확대를 받지 않고, textLength로 세 줄 폭을 정확히 같게 고정할 수 있다.
// 구성: 작은 IM MODEL / 큰 LIVE / 작은 아임모델 라이브 — 위·아래 줄은 폭 W, LIVE는 폭 LW로 더 길게.

const W = 100;
const LW = 118; // LIVE만 위·아래 줄보다 오른쪽으로 18% 더 나오게
const S1 = 20.7; // "IM MODEL" (실측 4.83em → 폭 100)
const S2 = 48 * (LW / W); // "LIVE" (실측 2.08em → 폭 LW)
const S3 = 15.8; // "아임모델 라이브" (실측 6.33em → 폭 100)
const Y1 = S1 * 0.74; // 대문자 높이 ≈ 0.72em 기준 줄 배치
const Y2 = Y1 + 3 + S2 * 0.72;
const Y3 = Y2 + 4.5 + S3 * 0.86;
const H = Y3 + S3 * 0.16;

export default function HeroTitle() {
  return (
    <h1 className="hero-title">
      <span className="sr-only">IM MODEL LIVE 아임모델 라이브</span>
      <svg viewBox={`0 0 ${LW} ${H.toFixed(1)}`} className="hero-title-svg" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="heroTitleGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e879a0" />
            <stop offset="100%" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        <text x="0" y={Y1} fontSize={S1} textLength={W} lengthAdjust="spacingAndGlyphs">IM MODEL</text>
        <text x="0" y={Y2} fontSize={S2} textLength={LW} lengthAdjust="spacingAndGlyphs" fill="url(#heroTitleGrad)">LIVE</text>
        <text x="0" y={Y3} fontSize={S3} textLength={W} lengthAdjust="spacingAndGlyphs">아임모델 라이브</text>
      </svg>
    </h1>
  );
}
