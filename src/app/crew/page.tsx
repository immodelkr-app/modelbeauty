"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

const PLATFORM_LABEL: Record<string, string> = {
  youtube: "유튜브", naver: "네이버 쇼핑라이브", coupang: "쿠팡 라이브", grip: "그립", modelbeauty: "모델뷰티 앱",
  tiktok: "틱톡", band: "밴드", instagram: "인스타", etc: "기타",
};
const LOCATION_LABEL: Record<string, string> = { studio: "당산 스튜디오", onsite: "출장" };
const STATUS_LABEL: Record<string, string> = { scheduled: "예정", done: "완료", canceled: "취소" };

interface Channel { platform: string; live_stream_id: string | null; sales: number | null; views: number | null }
interface Broadcast {
  id: string;
  title: string;
  url: string | null;
  status: string;
  scheduled_at: string;
  ended_at: string | null;
  location_type: string;
  location_detail: string | null;
  vendor: { name: string } | null;
  channels: Channel[];
  orders: { count: number; paidTotal: number; unpaid: number; unshipped: number };
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const when = (b: Broadcast) => {
  const d = new Date(b.scheduled_at);
  const day = d.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  const t = (x: Date) => x.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} ${t(d)}${b.ended_at ? ` ~ ${t(new Date(b.ended_at))}` : ""}`;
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
  const [form, setForm] = useState<Record<string, { sales: string; views: string }>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crew/broadcasts");
      const result = await res.json();
      if (result.success) {
        setCrew(result.data.crew);
        setBroadcasts(result.data.broadcasts);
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
  const past = broadcasts.filter((b) => Date.parse(b.scheduled_at) < todayStart.getTime()).reverse();
  const list = tab === "upcoming" ? upcoming : past;

  const openResult = (b: Broadcast) => {
    setEditing(b.id);
    setForm(Object.fromEntries(b.channels.filter((c) => !c.live_stream_id).map((c) => [c.platform, { sales: c.sales?.toString() ?? "", views: c.views?.toString() ?? "" }])));
  };

  const saveResult = async (id: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/crew/broadcasts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ results: Object.entries(form).map(([platform, v]) => ({ platform, ...v })) }),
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

  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: "1.25rem 1rem 3rem" }}>
      <header style={{ marginBottom: "1rem" }}>
        <p style={{ margin: 0, fontSize: "0.85rem", color: "#6b7280" }}>IM MODEL 크루</p>
        <h1 style={{ margin: "0.15rem 0 0", fontSize: "1.4rem" }}>{crew ? `${crew.nickname}님의 방송` : "크루 홈"}</h1>
      </header>

      {loading && !crew ? (
        <p style={{ textAlign: "center", color: "#9ca3af", padding: "3rem 0" }}>불러오는 중...</p>
      ) : error ? (
        <div style={{ ...card, textAlign: "center", padding: "2rem 1rem" }}>
          <p style={{ margin: "0 0 1rem", fontSize: "1rem" }}>{error}</p>
          <Link href="/" style={{ color: "#db2777", fontWeight: 700 }}>모델뷰티 홈으로</Link>
        </div>
      ) : (
        <>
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

          {list.length === 0 && <p style={{ ...card, textAlign: "center", color: "#9ca3af" }}>{tab === "upcoming" ? "예정된 방송이 없습니다" : "최근 60일간 지난 방송이 없습니다"}</p>}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {list.map((b) => {
              const started = Date.parse(b.scheduled_at) <= Date.now();
              const editableChannels = b.channels.filter((c) => !c.live_stream_id);
              const missing = editableChannels.some((c) => c.sales == null && c.views == null);
              return (
                <article key={b.id} style={{ ...card, opacity: b.status === "canceled" ? 0.55 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <div>
                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#db2777", fontWeight: 700 }}>{when(b)}</p>
                      <h2 style={{ margin: "0.2rem 0", fontSize: "1.1rem" }}>{b.title}</h2>
                    </div>
                    <span style={{ flexShrink: 0, fontSize: "0.75rem", fontWeight: 700, padding: "3px 9px", borderRadius: 999, background: b.status === "done" ? "#dcfce7" : b.status === "canceled" ? "#f3f4f6" : "#dbeafe", color: b.status === "done" ? "#15803d" : b.status === "canceled" ? "#6b7280" : "#1d4ed8" }}>
                      {STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </div>

                  <dl style={{ display: "grid", gridTemplateColumns: "4.5rem 1fr", gap: "0.3rem 0.5rem", margin: "0.5rem 0", fontSize: "0.92rem" }}>
                    <dt style={{ color: "#6b7280" }}>브랜드</dt><dd style={{ margin: 0, fontWeight: 600 }}>{b.vendor?.name ?? "-"}</dd>
                    <dt style={{ color: "#6b7280" }}>장소</dt><dd style={{ margin: 0 }}>{LOCATION_LABEL[b.location_type] ?? b.location_type}{b.location_detail ? ` · ${b.location_detail}` : ""}</dd>
                    <dt style={{ color: "#6b7280" }}>채널</dt>
                    <dd style={{ margin: 0 }}>
                      {b.channels.map((c) => (
                        <div key={c.platform}>
                          {PLATFORM_LABEL[c.platform] ?? c.platform}
                          {started && (
                            <span style={{ color: c.live_stream_id ? "#2563eb" : c.sales == null && c.views == null ? "#b45309" : "#374151", fontSize: "0.85rem" }}>
                              {" · "}
                              {c.live_stream_id ? "자동 집계" : c.sales == null && c.views == null ? "결과 미입력" : `${won(c.sales ?? 0)} · 조회 ${(c.views ?? 0).toLocaleString("ko-KR")}`}
                            </span>
                          )}
                        </div>
                      ))}
                    </dd>
                    {b.orders.count > 0 && (
                      <>
                        <dt style={{ color: "#6b7280" }}>폼 주문</dt>
                        <dd style={{ margin: 0 }}>{b.orders.count}건 · 입금 {won(b.orders.paidTotal)}{b.orders.unpaid ? ` · 미입금 ${b.orders.unpaid}` : ""}</dd>
                      </>
                    )}
                  </dl>

                  {b.url && <a href={b.url} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", fontSize: "0.9rem", color: "#2563eb", marginBottom: "0.5rem" }}>방송 링크 열기 ↗</a>}

                  {started && b.status !== "canceled" && editableChannels.length > 0 && (
                    editing === b.id ? (
                      <div style={{ borderTop: "1px solid #f3f4f6", paddingTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                        {editableChannels.map((c) => (
                          <fieldset key={c.platform} style={{ border: 0, margin: 0, padding: 0 }}>
                            <legend style={{ fontWeight: 700, fontSize: "0.95rem", marginBottom: 4 }}>{PLATFORM_LABEL[c.platform] ?? c.platform}</legend>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                              <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                                매출(원)
                                <input style={input} inputMode="numeric" value={form[c.platform]?.sales ?? ""} onChange={(e) => setForm((f) => ({ ...f, [c.platform]: { ...f[c.platform], sales: e.target.value } }))} />
                              </label>
                              <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                                조회수
                                <input style={input} inputMode="numeric" value={form[c.platform]?.views ?? ""} onChange={(e) => setForm((f) => ({ ...f, [c.platform]: { ...f[c.platform], views: e.target.value } }))} />
                              </label>
                            </div>
                          </fieldset>
                        ))}
                        <p style={{ margin: 0, fontSize: "0.78rem", color: "#6b7280" }}>각 플랫폼 방송 결과 화면의 숫자를 그대로 적어주세요. 구글폼 주문은 자동 집계되니 빼고 입력하세요.</p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
                          <button onClick={() => setEditing(null)} style={{ padding: "0.8rem", borderRadius: 10, border: "1px solid #d1d5db", background: "#fff", fontSize: "1rem" }}>취소</button>
                          <button onClick={() => saveResult(b.id)} disabled={saving} style={{ padding: "0.8rem", borderRadius: 10, border: 0, background: "#db2777", color: "#fff", fontWeight: 700, fontSize: "1rem" }}>{saving ? "저장 중..." : "결과 저장"}</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => openResult(b)} style={{ width: "100%", padding: "0.8rem", borderRadius: 10, border: 0, fontWeight: 700, fontSize: "1rem", background: missing ? "#db2777" : "#f3f4f6", color: missing ? "#fff" : "#374151" }}>
                        {missing ? "방송 결과 입력하기" : "결과 수정"}
                      </button>
                    )
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </main>
  );
}
