// ============================================================
// /live-order — 통합 라이브 주문서: 크루(방송)를 고르면 그 방송 주문서가 열린다 (비회원)
// 연속 방송이면 앞 방송(종료 2시간 뒤까지)과 다음 방송이 함께 보인다
// ============================================================

import Link from "next/link";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { orderTimes, todaySlots } from "@/lib/external-activity";
import { crewSlug, openActivities, orderNotice } from "@/lib/live-form-orders";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LiveOrderPickPage({ searchParams }: { searchParams: Promise<{ crew?: string }> }) {
  const { crew } = await searchParams;
  const admin = createSupabaseAdmin();
  const [open, notice] = await Promise.all([openActivities(admin), orderNotice(admin)]);
  const slots = todaySlots(open).map((a) => ({ id: a.id, slug: crewSlug(a.crew_ids), name: a.crew_label.replace(/\s*라이브$/, ""), ...orderTimes(a) }));
  const picked = slots.find((s) => s.slug === crew);

  if (picked) {
    return (
      <>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: "0.75rem", padding: "0.75rem 1rem", background: "#f5f3ff", borderRadius: 12 }}>
          <span><b style={{ color: "#6d28d9" }}>{picked.name}</b><span style={{ display: "block", fontSize: "0.85rem", color: "#555" }}>{picked.time} 방송</span></span>
          <Link href="/live-order" style={{ flexShrink: 0, padding: "0.5rem 0.75rem", border: "1px solid #c4b5fd", borderRadius: 10, background: "#fff", color: "#6d28d9", fontSize: "0.9rem", fontWeight: 700 }}>크루 바꾸기</Link>
        </div>
        <LiveOrderForm key={picked.id} activityId={picked.id} notice={notice} crewName={picked.name} />
      </>
    );
  }
  if (!slots.length) return <p style={{ marginTop: "1rem" }}>지금은 주문을 받는 방송이 없습니다. 방송하는 날 다시 열어주세요.</p>;
  return (
    <>
      {crew && <p role="alert" style={{ color: "#b45309", margin: "0.75rem 0 0" }}>선택하신 방송은 주문이 마감되었습니다.</p>}
      <p style={{ fontWeight: 700, margin: "1rem 0 0.75rem" }}>어느 크루의 방송을 보고 주문하시나요?</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.75rem" }}>
        {slots.map((s) => (
          <Link key={s.id} href={`/live-order?crew=${s.slug}`} style={{ padding: "1.1rem 0.75rem", border: "2px solid #c4b5fd", borderRadius: 14, background: "#faf5ff", color: "#111", textAlign: "center", textDecoration: "none" }}>
            <b style={{ display: "block", fontSize: "1.15rem", color: "#6d28d9" }}>{s.name}</b>
            <span style={{ display: "block", marginTop: 4, fontSize: "0.9rem" }}>{s.time} 방송</span>
            <span style={{ display: "block", fontSize: "0.8rem", color: "#555" }}>{s.until}까지 주문</span>
          </Link>
        ))}
      </div>
    </>
  );
}
