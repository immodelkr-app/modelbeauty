// ============================================================
// /live-order/[crews] — 크루별 고정 라이브 주문서 (비회원). 주소는 그대로 두고 지금 방송에 자동 연결
// ============================================================

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { crewSlug, openActivities, orderNotice } from "@/lib/live-form-orders";
import { orderSlot, slotParts } from "@/lib/external-activity";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const TITLE = "아임모델 라이브 주문서";
const DESC = "방송에서 보신 상품을 주문해 주세요.";
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESC,
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  openGraph: { type: "website", locale: "ko_KR", siteName: "아임모델 라이브", title: TITLE, description: DESC },
};

export default async function LiveOrderPage({ params }: { params: Promise<{ crews: string }> }) {
  const { crews } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{8}){0,9}$/.test(crews)) notFound();

  const admin = createSupabaseAdmin();
  const [open, notice] = await Promise.all([openActivities(admin), orderNotice(admin)]);
  const activity = orderSlot(open.filter((a) => crewSlug(a.crew_ids ?? []) === crews));

  return (
    <div style={{ maxWidth: 480, margin: "1.5rem auto", padding: "1.5rem", background: "#fff", color: "#111", borderRadius: 16, boxShadow: "0 6px 24px rgba(0,0,0,0.06)" }}>
      <h1 style={{ fontSize: "1.35rem", margin: 0 }}>{TITLE}</h1>
      {activity ? (
        <>
          <p style={{ color: "#6d28d9", fontWeight: 700, margin: "0.5rem 0 0" }}>{activity.crew_label} · {slotParts({ scheduled_at: activity.scheduled_at, ended_at: null }).date} 방송</p>
          <p style={{ color: "#555", margin: "0.25rem 0 0" }}>{activity.title}</p>
          <LiveOrderForm activityId={activity.id} notice={notice} />
        </>
      ) : (
        <p style={{ marginTop: "1rem" }}>지금은 주문을 받는 방송이 없습니다. 다음 방송이 정해지면 주문할 수 있어요.</p>
      )}
    </div>
  );
}
