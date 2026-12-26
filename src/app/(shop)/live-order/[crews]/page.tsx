// ============================================================
// /live-order/[crews] — 크루별 고정 라이브 주문서 (비회원). 주소는 그대로 두고 지금 방송에 자동 연결
// ============================================================

import { notFound } from "next/navigation";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { crewSlug, openActivities, orderNotice } from "@/lib/live-form-orders";
import { orderSlot } from "@/lib/external-activity";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LiveOrderPage({ params }: { params: Promise<{ crews: string }> }) {
  const { crews } = await params;
  if (!/^[0-9a-f]{8}(-[0-9a-f]{8}){0,9}$/.test(crews)) notFound();

  const admin = createSupabaseAdmin();
  const [open, notice] = await Promise.all([openActivities(admin), orderNotice(admin)]);
  const activity = orderSlot(open.filter((a) => crewSlug(a.crew_ids ?? []) === crews));

  return (
    <>
      {activity ? (
        <>
          <p style={{ color: "#6d28d9", fontWeight: 700, margin: "0.5rem 0 0" }}>{activity.crew_label}</p>
          <LiveOrderForm activityId={activity.id} notice={notice} />
        </>
      ) : (
        <p style={{ marginTop: "1rem" }}>지금은 주문을 받는 방송이 없습니다. 다음 방송이 정해지면 주문할 수 있어요.</p>
      )}
    </>
  );
}
