import type { Metadata } from "next";
import "@/app/admin/admin.css";

export const metadata: Metadata = {
  title: "입점업체 센터",
  robots: { index: false, follow: false },
};

export default function PartnerLayout({ children }: { children: React.ReactNode }) {
  return <div style={{ minHeight: "100dvh", background: "#f6f6f8" }}>{children}</div>;
}
