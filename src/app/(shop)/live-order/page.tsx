// ============================================================
// /live-order — 통합 라이브 주문서: 크루(방송)를 고르면 그 방송 주문서가 열린다 (비회원)
// 연속 방송이면 앞 방송(종료 2시간 뒤까지)과 다음 방송이 함께 보인다
// ============================================================

import Link from "next/link";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { orderTimes, todaySlots, weekSlots } from "@/lib/external-activity";
import { openActivities, orderNotice } from "@/lib/live-form-orders";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function LiveOrderPickPage({ searchParams }: { searchParams: Promise<{ b?: string }> }) {
  const { b } = await searchParams;
  const admin = createSupabaseAdmin();
  const [open, notice] = await Promise.all([openActivities(admin), orderNotice(admin)]);
  const show = (a: (typeof open)[number]) => ({
    id: a.id,
    name: a.crew_label.replace(/\s*라이브$/, ""),
    date: new Date(a.scheduled_at).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" }),
    ...orderTimes(a),
  });
  const slots = todaySlots(open).map(show);
  const week = weekSlots(open).map(show).filter((a) => !slots.some((s) => s.id === a.id));
  const picked = [...slots, ...week].find((s) => s.id === b);
  const noLogin = <p style={{ margin: "0.5rem 0 0", color: "#555", fontSize: "0.95rem" }}>로그인 없이 주문할 수 있어요.</p>;

  if (picked) {
    return (
      <>
        {noLogin}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: "0.75rem", padding: "0.75rem 1rem", background: "#f5f3ff", borderRadius: 12 }}>
          <span><b style={{ fontSize: "1.15rem", color: "#6d28d9" }}>{picked.name}</b><b style={{ display: "block", fontSize: "1rem" }}>{picked.date}</b><span style={{ fontSize: "0.9rem", color: "#555" }}>{picked.time} 방송</span></span>
          <Link href="/live-order" style={{ flexShrink: 0, padding: "0.5rem 0.75rem", border: "1px solid #c4b5fd", borderRadius: 10, background: "#fff", color: "#6d28d9", fontSize: "0.9rem", fontWeight: 700 }}>방송 바꾸기</Link>
        </div>
        <LiveOrderForm key={picked.id} activityId={picked.id} notice={notice} crewName={picked.name} />
      </>
    );
  }
  const closed = b && <p role="alert" style={{ color: "#b45309", margin: "0.75rem 0 0" }}>선택하신 방송은 주문이 마감되었습니다.</p>;
  const schedule = week.length > 0 && (
    <section style={{ marginTop: "1.5rem" }}>
      <h2 style={{ fontSize: "1.05rem", margin: "0 0 0.5rem" }}>방송 예정</h2>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {week.map((a) => (
          <li key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "0.8rem 0", borderTop: "1px solid #eee" }}>
            <span>
              <b style={{ display: "block" }}>{a.date}</b>
              <span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{a.time}</span>
              <b style={{ color: "#6d28d9" }}>{a.name}</b>
            </span>
            <Link href={`/live-order?b=${a.id}`} aria-label={`${a.date} ${a.name} 방송 주문하기`} style={{ flexShrink: 0, padding: "0.75rem 1.1rem", borderRadius: 12, background: "#7c3aed", color: "#fff", fontWeight: 700, textDecoration: "none" }}>주문하기</Link>
          </li>
        ))}
      </ul>
    </section>
  );
  if (!slots.length)
    return (
      <>
        {week.length > 0 && noLogin}
        {closed}
        <p style={{ marginTop: "1rem" }}>{week.length ? "지금 진행 중인 방송은 없습니다. 예정된 방송을 골라 미리 주문할 수 있어요." : "지금은 주문을 받는 방송이 없습니다. 방송하는 날 다시 열어주세요."}</p>
        {schedule}
      </>
    );
  return (
    <>
      {noLogin}
      {closed}
      <p style={{ fontWeight: 700, margin: "1rem 0 0.75rem" }}>어느 크루의 방송을 보고 주문하시나요?</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: "0.75rem" }}>
        {slots.map((s) => (
          <Link key={s.id} href={`/live-order?b=${s.id}`} style={{ padding: "1.1rem 0.75rem", border: "2px solid #c4b5fd", borderRadius: 14, background: "#faf5ff", color: "#111", textAlign: "center", textDecoration: "none" }}>
            <b style={{ display: "block", fontSize: "1.15rem", color: "#6d28d9" }}>{s.name}</b>
            <span style={{ display: "block", marginTop: 4, fontSize: "0.9rem" }}>{s.time} 방송</span>
            <span style={{ display: "block", fontSize: "0.8rem", color: "#555" }}>{s.until}까지 주문</span>
          </Link>
        ))}
      </div>
      {schedule}
    </>
  );
}
