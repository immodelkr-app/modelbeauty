// ============================================================
// /live-order — 통합 라이브 주문서: 크루(방송)를 고르면 그 방송 주문서가 열린다 (비회원)
// 주문하기 버튼은 지금 방송(종료 2시간 뒤까지)에만. 예정 방송 미리 주문은 주문받는 방송이 없을 때만 (다른 크루로 잘못 주문 방지)
// ============================================================

import Link from "next/link";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { nowSlots, orderTimes, slotPhase, weekSlots } from "@/lib/external-activity";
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
    phase: slotPhase(a),
    ...orderTimes(a),
  });
  const slots = nowSlots(open).map(show);
  const week = weekSlots(open).map(show).filter((a) => !slots.some((s) => s.id === a.id));
  const picked = (slots.length ? slots : week).find((s) => s.id === b);
  const upcoming = week.find((s) => s.id === b);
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
  const closed = b && <p role="alert" style={{ color: "#b45309", margin: "0.75rem 0 0" }}>{upcoming ? `${upcoming.name} 방송은 아직 시작 전입니다. 지금 방송을 확인해주세요.` : "선택하신 방송은 주문이 마감되었습니다."}</p>;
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
            {slots.length ? (
              <span style={{ flexShrink: 0, fontSize: "0.9rem", color: "#555" }}>방송 예정</span>
            ) : (
              <Link href={`/live-order?b=${a.id}`} aria-label={`${a.date} ${a.name} 방송 미리 주문`} style={{ flexShrink: 0, padding: "0.75rem 1.1rem", border: "1px solid #c4b5fd", borderRadius: 12, background: "#fff", color: "#6d28d9", fontWeight: 700, textDecoration: "none" }}>미리 주문</Link>
            )}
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
      <ul style={{ listStyle: "none", margin: "1rem 0 0", padding: 0, display: "grid", gap: "0.75rem" }}>
        {slots.map((s) => (
          <li key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "1rem", border: "2px solid #c4b5fd", borderRadius: 14, background: "#faf5ff" }}>
            <span>
              <b style={{ display: "block", fontSize: "0.9rem", color: s.phase === "ended" ? "#555" : "#dc2626" }}>{{ live: "🔴 지금 방송 중", soon: "곧 방송 시작", ended: "방송 종료" }[s.phase]}</b>
              <b style={{ display: "block", fontSize: "1.25rem", color: "#6d28d9" }}>{s.name}</b>
              <b style={{ display: "block" }}>{s.date}</b>
              <span style={{ display: "block", fontSize: "0.9rem" }}>{s.time}</span>
              <span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{s.until}까지 주문</span>
            </span>
            <Link href={`/live-order?b=${s.id}`} aria-label={`${s.name} 방송 주문하기`} style={{ flexShrink: 0, padding: "0.75rem 1.1rem", borderRadius: 12, background: "#7c3aed", color: "#fff", fontWeight: 700, textDecoration: "none" }}>주문하기</Link>
          </li>
        ))}
      </ul>
      {schedule}
    </>
  );
}
