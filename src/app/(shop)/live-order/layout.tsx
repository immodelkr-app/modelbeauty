// 라이브 주문서 공통 틀: 통합(/live-order)과 크루별(/live-order/[crews])이 함께 쓴다

import type { Metadata } from "next";

const TITLE = "아임모델 라이브 주문서";
const DESC = "방송에서 보신 상품을 주문해 주세요.";
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESC,
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  openGraph: { type: "website", locale: "ko_KR", siteName: "아임모델 라이브", title: TITLE, description: DESC, images: [{ url: "/og-live-order.png", width: 1200, height: 630, alt: TITLE }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESC, images: ["/og-live-order.png"] },
};

export default function LiveOrderLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="live-order-sheet" style={{ maxWidth: 480, margin: "1.5rem auto", padding: "1.5rem 1.1rem", background: "#fff", color: "#111", borderRadius: 16, boxShadow: "0 6px 24px rgba(0,0,0,0.06)" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 800, letterSpacing: "-0.03em", margin: 0 }}>{TITLE}</h1>
      {children}
    </div>
  );
}
