// ============================================================
// /live-order — 통합 라이브 주문서: 크루(방송)를 고르면 그 방송 주문서가 열린다 (비회원)
// 주문하기 버튼은 지금 방송(종료 2시간 뒤까지)에만. 예정 방송 미리 주문은 주문받는 방송이 없을 때만 (다른 크루로 잘못 주문 방지)
// 지난 방송 주문은 종료 7일 뒤까지 항상 열어 둔다
// ============================================================

import Link from "next/link";
import LiveOrderForm from "@/components/live/LiveOrderForm";
import { nowSlots, orderTimes, pastSlots, slotPhase, weekSlots } from "@/lib/external-activity";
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
  const past = pastSlots(open).map(show).filter((a) => !slots.some((s) => s.id === a.id));
  const picked = [...(slots.length ? slots : week), ...past].find((s) => s.id === b);
  const upcoming = week.find((s) => s.id === b);
  const noLogin = <p style={{ margin: "0.25rem 0 0", color: "#666", fontSize: "0.95rem" }}>로그인 없이 주문할 수 있어요.</p>;

  if (picked) {
    return (
      <>
        {noLogin}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginTop: "0.75rem", padding: "0.75rem 1rem", background: "#f5f3ff", borderRadius: 12 }}>
          <span><b style={{ display: "block", fontSize: "1.3rem", fontWeight: 800, letterSpacing: "-0.02em", color: "#5b21b6" }}>{picked.name}</b><span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{picked.date}</span><span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{picked.time}</span></span>
          <Link href="/live-order" style={{ flexShrink: 0, padding: "0.5rem 0.75rem", border: "1px solid #c4b5fd", borderRadius: 10, background: "#fff", color: "#6d28d9", fontSize: "0.9rem", fontWeight: 700 }}>방송 바꾸기</Link>
        </div>
        <LiveOrderForm key={picked.id} activityId={picked.id} notice={notice} crewName={picked.name} />
      </>
    );
  }
  const closed = b && <p role="alert" style={{ color: "#b45309", margin: "0.75rem 0 0" }}>{upcoming ? `${upcoming.name} 방송은 아직 시작 전입니다. 지금 방송을 확인해주세요.` : "선택하신 방송은 주문이 마감되었습니다."}</p>;
  const list = (title: string, items: typeof week, action: string) => items.length > 0 && (
    <section style={{ marginTop: "1.75rem" }}>
      <h2 style={{ fontSize: "1.1rem", fontWeight: 800, letterSpacing: "-0.02em", margin: "0 0 0.5rem" }}>{title}</h2>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {items.map((a) => (
          <li key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "0.8rem 0", borderTop: "1px solid #eee" }}>
            <span>
              <b style={{ display: "block", fontSize: "1.1rem" }}>{a.name}</b>
              <span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{a.date}</span>
              <span style={{ display: "block", fontSize: "0.9rem", color: "#555" }}>{a.time}</span>
            </span>
            {!action ? (
              <span style={{ flexShrink: 0, padding: "0.25rem 0.7rem", borderRadius: 999, background: "#f3f4f6", fontSize: "0.85rem", color: "#555" }}>방송 예정</span>
            ) : (
              <Link href={`/live-order?b=${a.id}`} aria-label={`${a.date} ${a.name} 방송 ${action}`} style={{ flexShrink: 0, padding: "0.75rem 1.1rem", border: "1px solid #c4b5fd", borderRadius: 12, background: "#fff", color: "#6d28d9", fontWeight: 700, textDecoration: "none" }}>{action}</Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
  const schedule = (
    <>
      {list("방송 예정", week, slots.length ? "" : "미리 주문")}
      {list("지난 방송", past, "주문하기")}
    </>
  );
  if (!slots.length)
    return (
      <>
        {week.length + past.length > 0 && noLogin}
        {closed}
        <p style={{ marginTop: "1rem", padding: "0.85rem 1rem", borderRadius: 12, background: "#f5f3ff", fontSize: "0.95rem", lineHeight: 1.55, wordBreak: "keep-all" }}>{week.length ? "지금 진행 중인 방송은 없습니다. 예정된 방송을 골라 미리 주문할 수 있어요." : past.length ? "지금 진행 중인 방송은 없습니다. 지난 방송을 골라 주문할 수 있어요." : "지금은 주문을 받는 방송이 없습니다. 방송하는 날 다시 열어주세요."}</p>
        {schedule}
      </>
    );
  return (
    <>
      {noLogin}
      {closed}
      <ul style={{ listStyle: "none", margin: "1rem 0 0", padding: 0, display: "grid", gap: "0.75rem" }}>
        {slots.map((s) => {
          const on = s.phase !== "ended"; // 방송 중(곧 시작 포함)은 진한 카드, 끝난 방송은 연한 카드
          return (
            <li key={s.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "1.1rem 1rem", borderRadius: 16, ...(on ? { background: "linear-gradient(135deg, #5b21b6, #7c3aed)", color: "#fff" } : { background: "#f5f3ff", color: "#111" }) }}>
              <span>
                <b style={{ display: "inline-block", padding: "0.15rem 0.6rem", borderRadius: 999, background: on ? "#dc2626" : "#6b7280", color: "#fff", fontSize: "0.8rem" }}>{{ live: "● 지금 방송 중", soon: "곧 방송 시작", ended: "방송 종료" }[s.phase]}</b>
                <b style={{ display: "block", margin: "0.35rem 0 0.15rem", fontSize: "1.5rem", fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.25 }}>{s.name}</b>
                <span style={{ display: "block", fontSize: "0.9rem" }}>{s.date}</span>
                <span style={{ display: "block", fontSize: "0.9rem" }}>{s.time}</span>
                <b style={{ display: "block", marginTop: "0.25rem", fontSize: "0.9rem" }}>{s.until}까지 주문</b>
              </span>
              <Link href={`/live-order?b=${s.id}`} aria-label={`${s.name} 방송 주문하기`} style={{ flexShrink: 0, padding: "0.9rem 1.1rem", borderRadius: 12, background: on ? "#fff" : "var(--mb-gradient)", color: on ? "#5b21b6" : "#fff", fontSize: "1.05rem", fontWeight: 800, textDecoration: "none" }}>주문하기</Link>
            </li>
          );
        })}
      </ul>
      {schedule}
    </>
  );
}
