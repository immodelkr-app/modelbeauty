"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LOCATIONS, LOCATION_LABEL, isConfirmed, locationText, overlaps, slotParts, slotText } from "@/lib/external-activity";
import { crewMonth } from "@/lib/crew-month";

const PLATFORM_LABEL: Record<string, string> = {
  youtube: "유튜브", naver: "네이버 쇼핑라이브", coupang: "쿠팡 라이브", grip: "그립", modelbeauty: "아임모델 라이브 앱",
  tiktok: "틱톡", band: "밴드", instagram: "인스타", etc: "기타",
};
const STATUS_LABEL: Record<string, string> = { requested: "승인 대기", rejected: "반려", scheduled: "예정", done: "완료", canceled: "취소" };
const STATUS_STYLE: Record<string, { background: string; color: string }> = {
  requested: { background: "#fff7ed", color: "#c2410c" },
  rejected: { background: "#fef2f2", color: "#dc2626" },
  scheduled: { background: "#dbeafe", color: "#1d4ed8" },
  done: { background: "#dcfce7", color: "#15803d" },
  canceled: { background: "#f3f4f6", color: "#6b7280" },
};
interface Busy { id: string; crew_label: string; scheduled_at: string; ended_at: string | null; status: string }

interface Channel { platform: string; live_stream_id: string | null; sales: number | null; views: number | null }
interface Broadcast {
  id: string;
  crew_label: string;
  title: string;
  memo: string | null;
  report_note: string | null;
  reported_at: string | null;
  vendor_id: string | null;
  url: string | null;
  status: string;
  reject_reason: string | null;
  scheduled_at: string;
  ended_at: string | null;
  location_type: string;
  location_detail: string | null;
  vendor: { name: string } | null;
  channels: Channel[];
  orders: { count: number; gross: number; sale: number; crewSales: number | null; myFee: { amount: number; joint: boolean; share: number | null } | null; unpaid: number; unshipped: number };
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
// 앱 시청자·매출은 자동 집계라 크루가 조회수를 넣지 않는다
const isAutoChannel = (c: Channel) => !!c.live_stream_id || c.platform === "modelbeauty";
const CREW_PLATFORMS = ["modelbeauty", "youtube", "tiktok", "instagram", "band", "etc"]; // 네이버·쿠팡·그립은 당분간 미사용 (기존 방송에 있으면 아래에서 그대로 표시)
const EMPTY_SCHEDULE = { crew_label: "", title: "", scheduled_at: "", ended_at: "", vendor_id: "", location_type: "studio", location_detail: "", platforms: [] as string[], url: "", memo: "" };
const when = (b: Broadcast) => {
  const d = new Date(b.scheduled_at);
  const day = d.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  const t = (x: Date) => x.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} ${t(d)}${b.ended_at ? ` ~ ${t(new Date(b.ended_at))}` : ""}`;
};

// 크루매출 기준 내 비율: 공동 방송 "핸썸한수다 각 35%", 단독 방송 "65%"
const feeText = (b: Broadcast) => {
  const f = b.orders.myFee;
  if (f?.share == null) return "";
  const rate = `${Number(f.share.toFixed(1))}%`;
  return f.joint ? `${b.crew_label.replace(/\s*라이브$/, "")} 각 ${rate}` : rate;
};

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" };
const input: React.CSSProperties = { width: "100%", padding: "0.7rem", fontSize: "1rem", border: "1px solid #d1d5db", borderRadius: 10, boxSizing: "border-box" };

export default function CrewHomePage() {
  const [crew, setCrew] = useState<{ name: string; nickname: string } | null>(null);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ scheduled_at: "", ended_at: "", note: "", views: {} as Record<string, string> });
  const [saving, setSaving] = useState(false);
  const [labels, setLabels] = useState<string[]>([]);
  const [orderLinks, setOrderLinks] = useState<{ slug: string; label: string; joint: boolean }[]>([]);
  const [copied, setCopied] = useState("");
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState<Busy[]>([]);
  const [schedule, setSchedule] = useState<Broadcast | "new" | null>(null);
  const [sForm, setSForm] = useState(EMPTY_SCHEDULE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crew/broadcasts");
      const result = await res.json();
      if (result.success) {
        setCrew(result.data.crew);
        setBroadcasts(result.data.broadcasts);
        setLabels(result.data.labels);
        setOrderLinks(result.data.orderLinks);
        setVendors(result.data.vendors);
        setBusy(result.data.busy);
        setError(null);
      } else setError(result.error ?? "불러올 수 없습니다.");
    } catch {
      setError("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // 오늘 0시 이후 시작 = 예정 탭 (오늘 방송은 끝나도 예정 탭에서 바로 결과 입력 가능)
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const upcoming = broadcasts.filter((b) => Date.parse(b.scheduled_at) >= todayStart.getTime());
  // 이번 달·지난달 내 매출 (확정 방송만, 입금완료된 주문 기준)
  const monthly = [0, 1].map((ago) => {
    const m = crewMonth(broadcasts, ago);
    return { ...m, shares: [...new Set(m.list.filter((b) => b.orders.sale > 0).map(feeText).filter(Boolean))].join(" · ") };
  });
  const past = broadcasts.filter((b) => Date.parse(b.scheduled_at) < todayStart.getTime()).reverse();
  const list = tab === "upcoming" ? upcoming : past;

  const copyLink = async (slug: string) => {
    const url = `https://www.modelbeauty.kr/live-order/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(slug);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      prompt("아래 주소를 길게 눌러 복사하세요.", url); // 일부 인앱 브라우저는 자동 복사를 막는다
    }
  };

  const openResult = (b: Broadcast) => {
    setEditing(b.id);
    setForm({
      scheduled_at: toLocalInput(b.scheduled_at),
      ended_at: b.ended_at ? toLocalInput(b.ended_at) : "",
      note: b.report_note ?? "",
      views: Object.fromEntries(b.channels.filter((c) => !isAutoChannel(c)).map((c) => [c.platform, c.views?.toString() ?? ""])),
    });
  };

  const saveResult = async (id: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/crew/broadcasts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : "",
          ended_at: form.ended_at ? new Date(form.ended_at).toISOString() : "",
          note: form.note,
          views: Object.entries(form.views).map(([platform, views]) => ({ platform, views })),
        }),
      });
      const result = await res.json();
      if (result.success) {
        setEditing(null);
        load();
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const openSchedule = (b: Broadcast | "new") => {
    setSchedule(b);
    setSForm(
      b === "new"
        ? { ...EMPTY_SCHEDULE, crew_label: labels[0] ?? "" }
        : {
            crew_label: b.crew_label, title: b.title, scheduled_at: toLocalInput(b.scheduled_at), ended_at: b.ended_at ? toLocalInput(b.ended_at) : "",
            vendor_id: b.vendor_id ?? "", location_type: b.location_type, location_detail: b.location_detail ?? "",
            platforms: b.channels.map((c) => c.platform), url: b.url ?? "", memo: b.memo ?? "",
          }
    );
  };

  // 신청 화면: 고른 날짜(없으면 앞으로 전체)의 이미 찬 시간대와 겹침 여부
  const busySlots = busy.filter((s) => (schedule === "new" || s.id !== schedule?.id) && (sForm.scheduled_at ? toLocalInput(s.scheduled_at).slice(0, 10) === sForm.scheduled_at.slice(0, 10) : Date.parse(s.scheduled_at) >= todayStart.getTime()));
  const mySlot = sForm.scheduled_at && sForm.ended_at > sForm.scheduled_at ? { scheduled_at: new Date(sForm.scheduled_at).toISOString(), ended_at: new Date(sForm.ended_at).toISOString() } : null;
  const taken = mySlot ? busy.find((s) => (schedule === "new" || s.id !== schedule?.id) && isConfirmed(s.status) && overlaps(s, mySlot)) : undefined;
  const needsApproval = schedule === "new" || (!!schedule && (schedule.status !== "scheduled" || sForm.scheduled_at !== toLocalInput(schedule.scheduled_at) || sForm.ended_at !== (schedule.ended_at ? toLocalInput(schedule.ended_at) : "")));

  const submitSchedule = async (cancel = false) => {
    if (!schedule) return;
    if (cancel && !confirm("이 방송을 취소할까요? 취소한 방송은 관리자만 되돌릴 수 있습니다.")) return;
    setSaving(true);
    try {
      const isNew = schedule === "new";
      const res = await fetch(isNew ? "/api/crew/broadcasts" : `/api/crew/broadcasts/${schedule.id}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cancel
            ? { cancel: true }
            : {
                ...sForm,
                scheduled_at: sForm.scheduled_at ? new Date(sForm.scheduled_at).toISOString() : "",
                ended_at: sForm.ended_at ? new Date(sForm.ended_at).toISOString() : null,
              }
        ),
      });
      const result = await res.json();
      if (result.success) {
        setSchedule(null);
        setTab("upcoming");
        load();
        if (!cancel && needsApproval) alert("신청했습니다. 관리자가 승인하면 확정됩니다.");
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const setS = (k: Exclude<keyof typeof EMPTY_SCHEDULE, "platforms">) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setSForm((f) => ({ ...f, [k]: e.target.value }));
  const field: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: "0.85rem", color: "#374151", fontWeight: 600 };

  return (
    // 기재 중엔 하단 여백을 크게: 카톡 인앱브라우저 등은 키보드가 화면을 덮기만 하고 줄여주지 않아 아래 입력칸·버튼까지 스크롤이 안 됨
    <main style={{ maxWidth: 480, margin: "0 auto", padding: `1.25rem 1rem ${editing ? "60vh" : "3rem"}` }}>
      <header style={{ marginBottom: "1rem" }}>
        <p style={{ margin: 0, fontSize: "0.85rem", color: "#6b7280" }}>IM MODEL 크루</p>
        <h1 style={{ margin: "0.15rem 0 0", fontSize: "1.4rem" }}>{crew ? `${crew.nickname}님의 방송` : "크루 홈"}</h1>
      </header>

      {loading && !crew ? (
        <p style={{ textAlign: "center", color: "#9ca3af", padding: "3rem 0" }}>불러오는 중...</p>
      ) : error ? (
        <div style={{ ...card, textAlign: "center", padding: "2rem 1rem" }}>
          <p style={{ margin: "0 0 1rem", fontSize: "1rem" }}>{error}</p>
          <Link href="/" style={{ color: "#db2777", fontWeight: 700 }}>아임모델 라이브 홈으로</Link>
        </div>
      ) : (
        <>
          <section aria-label="내 매출" style={{ ...card, marginBottom: "0.75rem" }}>
            <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>💰 내 매출</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {monthly.map((m) => (
                <div key={m.label} style={{ background: "#f9fafb", borderRadius: 12, padding: "0.75rem", fontSize: "0.82rem", color: "#4b5563", lineHeight: 1.6 }}>
                  <div style={{ fontWeight: 700, color: "#111827" }}>{m.label} · 방송 {m.list.length}회</div>
                  <div style={{ marginTop: 4 }}>총 판매가</div>
                  <div style={{ fontWeight: 600, color: "#111827" }}>{won(m.sale)}</div>
                  <div>크루매출</div>
                  <div style={{ fontWeight: 600, color: "#111827" }}>{won(m.crewSales)}</div>
                  <div>내 수수료{m.shares && ` (${m.shares})`}</div>
                  <div style={{ fontSize: "1.2rem", fontWeight: 800, color: "#db2777" }}>{won(m.fee)}</div>
                  {m.pending > 0 && <div style={{ color: "#b45309" }}>수수료 확인 중 {m.pending}건</div>}
                </div>
              ))}
            </div>
            <p style={{ margin: "0.5rem 0 0", fontSize: "0.75rem", color: "#6b7280" }}>입금이 확인된 주문 기준입니다. 크루매출은 판매금액에서 업체 물건값을 뺀 수수료 매출입니다.</p>
          </section>
          <Link href="/crew/shipping" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>📦 배송 관리 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>주소 확인 · 송장 입력</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <section aria-label="내 주문서 링크" style={{ ...card, marginBottom: "0.75rem", color: "#111827" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>🔗 내 주문서 링크</h2>
            {orderLinks.map((l) => (
              <div key={l.slug} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: "0.6rem" }}>
                <a href={`/live-order/${l.slug}`} target="_blank" rel="noreferrer" style={{ color: "#111827", fontWeight: 700 }}>
                  {l.label} <span style={{ fontWeight: 400, fontSize: "0.82rem", color: "#6b7280" }}>{l.joint ? "공동 방송용" : "단독 방송용"}</span>
                </a>
                <button onClick={() => copyLink(l.slug)} style={{ flexShrink: 0, padding: "0.5rem 0.9rem", border: 0, borderRadius: 10, background: "#7c3aed", color: "#fff", fontWeight: 700, cursor: "pointer" }}>{copied === l.slug ? "복사됨 ✓" : "복사"}</button>
              </div>
            ))}
            <p style={{ margin: "0.6rem 0 0", fontSize: "0.78rem", color: "#6b7280" }}>방송 시작 3시간 전부터 주문을 받습니다. 링크는 바뀌지 않습니다.</p>
          </section>
          <button
            onClick={() => openSchedule("new")}
            style={{ width: "100%", padding: "0.9rem", marginBottom: "0.75rem", borderRadius: 12, border: "2px dashed #db2777", background: "#fff", color: "#db2777", fontWeight: 700, fontSize: "1rem", cursor: "pointer" }}
          >
            + 방송 일정 신청
          </button>
          <div role="tablist" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "#e5e7eb", padding: 4, borderRadius: 12, marginBottom: "1rem" }}>
            {([["upcoming", `오늘·예정 (${upcoming.length})`], ["past", `지난 방송 (${past.length})`]] as const).map(([k, l]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                style={{ padding: "0.65rem", fontSize: "0.95rem", fontWeight: 700, border: 0, borderRadius: 9, cursor: "pointer", background: tab === k ? "#fff" : "transparent", color: tab === k ? "#111827" : "#6b7280" }}
              >
                {l}
              </button>
            ))}
          </div>

          {list.length === 0 && <p style={{ ...card, textAlign: "center", color: "#9ca3af" }}>{tab === "upcoming" ? "예정된 방송이 없습니다" : "최근 두 달간 지난 방송이 없습니다"}</p>}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {list.map((b) => {
              const started = Date.parse(b.scheduled_at) <= Date.now();
              const editableChannels = b.channels.filter((c) => !isAutoChannel(c));
              const missing = !b.reported_at;
              return (
                <article key={b.id} style={{ ...card, opacity: b.status === "canceled" || b.status === "rejected" ? 0.7 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <div>
                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#db2777", fontWeight: 700 }}>{when(b)}</p>
                      <h2 style={{ margin: "0.2rem 0", fontSize: "1.1rem" }}>{b.title}</h2>
                    </div>
                    <span style={{ flexShrink: 0, fontSize: "0.75rem", fontWeight: 700, padding: "3px 9px", borderRadius: 999, ...(STATUS_STYLE[b.status] ?? STATUS_STYLE.canceled) }}>
                      {STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </div>

                  {b.status === "requested" && <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "#c2410c" }}>관리자 승인을 기다리는 중입니다. 아직 확정된 일정이 아닙니다.</p>}
                  {b.status === "rejected" && <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "#dc2626", whiteSpace: "pre-wrap" }}>반려 사유: {b.reject_reason || "관리자에게 문의해주세요."}</p>}

                  <dl style={{ display: "grid", gridTemplateColumns: "4.5rem 1fr", gap: "0.3rem 0.5rem", margin: "0.5rem 0", fontSize: "0.92rem" }}>
                    <dt style={{ color: "#6b7280" }}>방송</dt><dd style={{ margin: 0, fontWeight: 600 }}>{b.crew_label}</dd>
                    <dt style={{ color: "#6b7280" }}>브랜드</dt><dd style={{ margin: 0, fontWeight: 600 }}>{b.vendor?.name ?? "-"}</dd>
                    <dt style={{ color: "#6b7280" }}>장소</dt><dd style={{ margin: 0 }}>{locationText(b.location_type, b.location_detail)}</dd>
                    <dt style={{ color: "#6b7280" }}>채널</dt>
                    <dd style={{ margin: 0 }}>
                      {b.channels.map((c) => (
                        <div key={c.platform}>
                          {PLATFORM_LABEL[c.platform] ?? c.platform}
                          {started && (isAutoChannel(c) || c.views != null) && (
                            <span style={{ color: isAutoChannel(c) ? "#2563eb" : "#374151", fontSize: "0.85rem" }}>
                              {" · "}
                              {isAutoChannel(c) ? "자동 집계" : `조회 ${(c.views ?? 0).toLocaleString("ko-KR")}`}
                            </span>
                          )}
                        </div>
                      ))}
                    </dd>
                    {b.report_note && (
                      <>
                        <dt style={{ color: "#6b7280" }}>특이사항</dt>
                        <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{b.report_note}</dd>
                      </>
                    )}
                    {b.orders.count > 0 && (
                      <>
                        <dt style={{ color: "#6b7280" }}>폼 주문</dt>
                        <dd style={{ margin: 0 }}>{b.orders.count}건{b.orders.unpaid ? ` · 미입금 ${b.orders.unpaid}건` : ""}</dd>
                        <dt style={{ color: "#6b7280" }}>입금 총액</dt>
                        <dd style={{ margin: 0 }}>{won(b.orders.gross)}</dd>
                        <dt style={{ color: "#6b7280" }}>총 판매가</dt>
                        <dd style={{ margin: 0 }}>{won(b.orders.sale)} <span style={{ fontSize: "0.78rem", color: "#6b7280" }}>택배비 제외</span></dd>
                        {b.orders.crewSales != null && (
                          <>
                            <dt style={{ color: "#6b7280" }}>크루매출</dt>
                            <dd style={{ margin: 0 }}>{won(b.orders.crewSales)}</dd>
                          </>
                        )}
                        {b.orders.myFee && (
                          <>
                            <dt style={{ color: "#6b7280" }}>내 수수료</dt>
                            <dd style={{ margin: 0, fontWeight: 700, color: "#db2777" }}>{won(b.orders.myFee.amount)} {feeText(b) && <span style={{ fontSize: "0.85rem", color: "#374151" }}>({feeText(b)})</span>}</dd>
                          </>
                        )}
                      </>
                    )}
                  </dl>

                  {["requested", "rejected", "scheduled"].includes(b.status) && !b.reported_at && (
                    <button onClick={() => openSchedule(b)} style={{ float: "right", padding: "0.35rem 0.75rem", borderRadius: 8, border: "1px solid #d1d5db", background: "#fff", fontSize: "0.85rem" }}>
                      {b.status === "rejected" ? "고쳐서 다시 신청" : "일정 수정"}
                    </button>
                  )}
                  {b.url && <a href={b.url} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", fontSize: "0.9rem", color: "#2563eb", marginBottom: "0.5rem" }}>방송 링크 열기 ↗</a>}

                  {started && isConfirmed(b.status) && (
                    editing === b.id ? (
                      <div style={{ borderTop: "1px solid #f3f4f6", paddingTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                        <p style={{ margin: 0, fontWeight: 700, fontSize: "0.95rem" }}>실제 방송 시간</p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
                          <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                            시작
                            <input style={input} type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm((f) => ({ ...f, scheduled_at: e.target.value }))} />
                          </label>
                          <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                            종료
                            <input style={input} type="datetime-local" value={form.ended_at} min={form.scheduled_at || undefined} onChange={(e) => setForm((f) => ({ ...f, ended_at: e.target.value }))} />
                          </label>
                        </div>
                        {editableChannels.length > 0 && (
                          <>
                            <p style={{ margin: "0.25rem 0 0", fontWeight: 700, fontSize: "0.95rem" }}>채널별 조회수</p>
                            {editableChannels.map((c) => (
                              <label key={c.platform} style={{ display: "grid", gridTemplateColumns: "7.5rem 1fr", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
                                {PLATFORM_LABEL[c.platform] ?? c.platform}
                                <input style={input} inputMode="numeric" placeholder="조회수" value={form.views[c.platform] ?? ""} onChange={(e) => setForm((f) => ({ ...f, views: { ...f.views, [c.platform]: e.target.value } }))} />
                              </label>
                            ))}
                          </>
                        )}
                        <label style={{ fontWeight: 700, fontSize: "0.95rem", display: "flex", flexDirection: "column", gap: 4 }}>
                          특이사항
                          <textarea style={{ ...input, minHeight: 90, fontWeight: 400 }} maxLength={2000} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="현장 이슈, 고객 반응, 재고·업체 요청 등" />
                        </label>
                        <p style={{ margin: 0, fontSize: "0.78rem", color: "#6b7280" }}>매출은 입력하지 않아도 됩니다. 구글폼 주문은 자동으로 집계됩니다.</p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
                          <button onClick={() => setEditing(null)} style={{ padding: "0.8rem", borderRadius: 10, border: "1px solid #d1d5db", background: "#fff", fontSize: "1rem" }}>취소</button>
                          <button onClick={() => saveResult(b.id)} disabled={saving} style={{ padding: "0.8rem", borderRadius: 10, border: 0, background: "#db2777", color: "#fff", fontWeight: 700, fontSize: "1rem" }}>{saving ? "저장 중..." : "기재 완료"}</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => openResult(b)} style={{ width: "100%", padding: "0.8rem", borderRadius: 10, border: 0, fontWeight: 700, fontSize: "1rem", background: missing ? "#db2777" : "#f3f4f6", color: missing ? "#fff" : "#374151" }}>
                        {missing ? "방송 결과 기재하기" : "기재 내용 수정"}
                      </button>
                    )
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {schedule && (
        <div role="dialog" aria-modal="true" aria-label={schedule === "new" ? "방송 일정 신청" : "방송 일정 수정"} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 50 }}>
          <div style={{ background: "#fff", width: "100%", maxWidth: 480, maxHeight: "92dvh", overflowY: "auto", borderRadius: "18px 18px 0 0", padding: "1.25rem 1rem 1.5rem", display: "flex", flexDirection: "column", gap: "0.8rem" }}>
            <div style={{ position: "sticky", top: "-1.25rem", zIndex: 1, background: "#fff", margin: "-1.25rem -1rem 0", padding: "1.1rem 1rem 0.6rem", borderBottom: "1px solid #f3f4f6", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>{schedule === "new" ? "방송 일정 신청" : "방송 일정 수정"}</h2>
              <button onClick={() => setSchedule(null)} aria-label="닫기" style={{ border: 0, background: "none", fontSize: "1.4rem", cursor: "pointer" }}>✕</button>
            </div>

            {schedule === "new" && labels.length > 1 && (
              <label style={field}>
                구글폼 크루 이름
                <select style={input} value={sForm.crew_label} onChange={setS("crew_label")}>
                  {labels.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <span style={{ fontWeight: 400, fontSize: "0.75rem", color: "#6b7280" }}>고객이 주문서에서 고르는 이름과 같아야 주문이 연결됩니다.</span>
              </label>
            )}
            <label style={field}>
              방송 제목
              <input style={input} value={sForm.title} onChange={setS("title")} maxLength={200} placeholder="예: 겨울 니트 특가 라이브" />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
              <label style={field}>
                시작 (필수)
                <input style={input} type="datetime-local" value={sForm.scheduled_at} onChange={setS("scheduled_at")} />
              </label>
              <label style={field}>
                종료 (필수)
                <input style={input} type="datetime-local" value={sForm.ended_at} onChange={setS("ended_at")} min={sForm.scheduled_at || undefined} />
              </label>
              <div style={{ background: "#f9fafb", borderRadius: 10, padding: "0.65rem 0.75rem", fontSize: "0.85rem", color: "#374151", lineHeight: 1.6 }}>
                {[
                  { title: "확정 방송일정", slots: busySlots.filter((s) => isConfirmed(s.status)), color: "#374151" },
                  { title: "승인 대기 중", slots: busySlots.filter((s) => !isConfirmed(s.status)), color: "#c2410c" },
                ].filter((g, i) => i === 0 || g.slots.length > 0).map((g, i) => (
                  <div key={g.title} style={{ marginTop: i ? 8 : 0, color: g.color }}>
                    <b>{g.title}{sForm.scheduled_at && " (선택한 날짜)"}</b>
                    {g.slots.length === 0 ? <div style={{ color: "#6b7280" }}>없습니다</div> : (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, max-content) 1fr", columnGap: 10, rowGap: 4, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
                        {g.slots.map((s) => {
                          const p = slotParts(s);
                          return (
                            <Fragment key={s.id}>
                              <span style={{ textAlign: "right" }}>{p.date}</span>
                              <span>{p.weekday}</span>
                              <span>{p.time}</span>
                              <span style={{ fontWeight: 700 }}>{p.length}</span>
                              <span style={{ minWidth: 0, wordBreak: "keep-all" }}>{s.crew_label}</span>
                            </Fragment>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p role="status" style={{ margin: 0, fontSize: "0.85rem", fontWeight: 600, color: "#dc2626" }}>{taken ? `${slotText(taken)}은 이미 예약된 시간입니다. 다른 시간을 선택해주세요.` : ""}</p>
            </div>
            <label style={field}>
              브랜드 (필수)
              <select style={input} value={sForm.vendor_id} onChange={setS("vendor_id")} required>
                <option value="">브랜드를 선택해주세요</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend style={{ ...field, marginBottom: 6 }}>방송 장소</legend>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {LOCATIONS.map((v) => {
                  const on = sForm.location_type === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSForm((f) => ({ ...f, location_type: v }))}
                      style={{ padding: "0.7rem 0.5rem", borderRadius: 12, fontSize: "0.92rem", border: on ? "2px solid #db2777" : "1px solid #d1d5db", background: on ? "#fdf2f8" : "#fff", color: on ? "#be185d" : "#374151", fontWeight: on ? 700 : 500 }}
                    >
                      {v === "onsite" ? "기타 (직접 입력)" : LOCATION_LABEL[v]}
                    </button>
                  );
                })}
              </div>
              {sForm.location_type === "onsite" && (
                <input style={{ ...input, marginTop: 8 }} value={sForm.location_detail} onChange={setS("location_detail")} maxLength={200} placeholder="장소를 입력해주세요 (예: 소고 성수 매장)" aria-label="기타 장소" />
              )}
            </fieldset>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend style={{ ...field, marginBottom: 6 }}>송출 채널 (여러 개 선택 가능)</legend>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {[...CREW_PLATFORMS, ...sForm.platforms.filter((p) => !CREW_PLATFORMS.includes(p))].map((p) => {
                  const on = sForm.platforms.includes(p);
                  const locked = schedule !== "new" && schedule.channels.some((c) => c.platform === p && c.live_stream_id); // 관리자가 연결한 앱 라이브 — 크루는 못 뺌
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      disabled={locked}
                      onClick={() => setSForm((f) => ({ ...f, platforms: on ? f.platforms.filter((x) => x !== p) : [...f.platforms, p] }))}
                      style={{ padding: "0.55rem 0.8rem", borderRadius: 999, fontSize: "0.9rem", border: on ? "2px solid #db2777" : "1px solid #d1d5db", background: on ? "#fdf2f8" : "#fff", color: on ? "#be185d" : "#374151", fontWeight: on ? 700 : 400 }}
                    >
                      {PLATFORM_LABEL[p] ?? p}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label style={field}>
              방송 링크
              <input style={input} value={sForm.url} onChange={setS("url")} placeholder="https:// (나중에 넣어도 됩니다)" inputMode="url" />
            </label>
            <label style={field}>
              메모
              <textarea style={{ ...input, minHeight: 70 }} value={sForm.memo} onChange={setS("memo")} maxLength={2000} />
            </label>

            {schedule !== "new" && schedule.status === "scheduled" && needsApproval && <p style={{ margin: 0, fontSize: "0.82rem", color: "#c2410c" }}>확정된 방송의 시간을 바꾸면 관리자 승인을 다시 받아야 합니다.</p>}
            <button onClick={() => submitSchedule()} disabled={saving || (!!taken && needsApproval)} style={{ padding: "0.9rem", borderRadius: 12, border: 0, opacity: taken && needsApproval ? 0.5 : 1, background: "#db2777", color: "#fff", fontWeight: 700, fontSize: "1.05rem" }}>
              {saving ? "저장 중..." : needsApproval ? "승인 신청" : "수정 저장"}
            </button>
            {schedule !== "new" && (
              <button onClick={() => submitSchedule(true)} disabled={saving} style={{ padding: "0.75rem", borderRadius: 12, border: "1px solid #fca5a5", background: "#fff", color: "#dc2626", fontWeight: 600, fontSize: "0.95rem" }}>
                이 방송 취소하기
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
