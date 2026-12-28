import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "크루 홈",
  robots: { index: false, follow: false },
};

export default function CrewLayout({ children }: { children: React.ReactNode }) {
  return <div className="crew-app" style={{ minHeight: "100dvh", background: "#f6f6f8" }}>{children}</div>;
}
