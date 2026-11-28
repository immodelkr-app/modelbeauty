"use client";

import { useState, useEffect, useCallback, useMemo } from "react";

const PLATFORM_LABEL: Record<string, string> = {
  youtube: "유튜브",
  tiktok: "틱톡",
  band: "밴드",
  instagram: "인스타",
  etc: "기타",
};
const STATUS_LABEL: Record<string, string> = { scheduled: "예정", done: "완료", canceled: "취소" };
const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  scheduled: { bg: "#dbeafe", fg: "#1d4ed8" },
  done: { bg: "#dcfce7", fg: "#15803d" },
  canceled: { bg: "#f3f4f6", fg: "#6b7280" },
};

interface Activity {
  id: string;
  crew_label: string;
  crew_ids: string[];
  platform: string;
  scheduled_at: string;
  title: string;
  url: string | null;
  status: string;
  memo: string | null;
}
interface SheetOrder {
  submitted_at: string | null;
  crew_label: string;
  broadcast_date: string | null;
  product_name: string | null;
  quantity_text: string | null;
  option_text: string | null;
  unit_price: number | null;
  total: number | null;
  paid: boolean;
  shipped: boolean;
}
interface Crew { id: string; name: string; nickname: string | null }

type Stats = { count: number; total: number; paidTotal: number; unpaid: number; unshipped: number; noPrice: number };

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toDatetimeLocal = (iso: string) => {
  const d = new Date(iso);
  return `${localDate(iso)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

function statsOf(orders: SheetOrder[]): Stats {
  const s: Stats = { count: 0, total: 0, paidTotal: 0, unpaid: 0, unshipped: 0, noPrice: 0 };
  for (const o of orders) {
    s.count++;
    s.total += o.total ?? 0;
    if (o.total == null) s.noPrice++;
    if (o.paid) s.paidTotal += o.total ?? 0;
    else s.unpaid++;
    if (o.paid && !o.shipped) s.unshipped++;
  }
  return s;
}

const EMPTY_FORM = { crew_label: "", crew_ids: [] as string[], platform: "youtube", scheduled_at: "", title: "", url: "", status: "scheduled", memo: "" };

export default function AdminExternalActivitiesPage() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [orders, setOrders] = useState<SheetOrder[]>([]);
  const [crews, setCrews] = useState<Crew[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${pad(now.getMonth() + 1)}`);
  const [crewFilter, setCrewFilter] = useState("all");
  const [editing, setEditing] = useState<Activity | "new" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/external-activities");
      const result = await res.json();
      if (result.success) {
        setActivities(result.data.activities);
        setOrders(result.data.orders);
        setCrews(result.data.crews);
        setLastSyncedAt(result.data.lastSyncedAt);
      } else alert(result.error ?? "불러올 수 없습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // 구글폼 크루 이름 후보: 시트 주문 + 기존 활동에 나온 이름
  const crewLabels = useMemo(
    () => [...new Set([...orders.map((o) => o.crew_label), ...activities.map((a) => a.crew_label)].filter(Boolean))].sort(),
    [orders, activities]
  );

  const inScope = (label: string, date: string | null) =>
    !!date && date.startsWith(month) && (crewFilter === "all" || label === crewFilter);

  const monthOrders = useMemo(() => orders.filter((o) => inScope(o.crew_label, o.broadcast_date)), [orders, month, crewFilter]); // eslint-disable-line react-hooks/exhaustive-deps
  const monthActivities = useMemo(
    () => activities.filter((a) => inScope(a.crew_label, localDate(a.scheduled_at))).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)),
    [activities, month, crewFilter] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const crewNames = (a: Activity) => a.crew_ids.map((id) => { const c = crews.find((x) => x.id === id); return c ? c.nickname || c.name : "(삭제된 크루)"; }).join(" + ");

  // 활동 ↔ 주문 매칭: 같은 폼 크루 이름 + 같은 방송 날짜
  const ordersOf = (a: Activity) => monthOrders.filter((o) => o.crew_label === a.crew_label && o.broadcast_date === localDate(a.scheduled_at));

  const byCrew = useMemo(() => {
    const groups = new Map<string, SheetOrder[]>();
    for (const o of monthOrders) groups.set(o.crew_label || "(크루 미선택)", [...(groups.get(o.crew_label || "(크루 미선택)") ?? []), o]);
    return [...groups.entries()].map(([label, list]) => ({ label, ...statsOf(list) }));
  }, [monthOrders]);

  // 일정이 등록되지 않은 날짜의 주문 (일정 누락 확인용)
  const unmatchedCount = useMemo(() => {
    const keys = new Set(activities.map((a) => `${a.crew_label}|${localDate(a.scheduled_at)}`));
    return monthOrders.filter((o) => !keys.has(`${o.crew_label}|${o.broadcast_date}`)).length;
  }, [activities, monthOrders]);

  const openForm = (a: Activity | "new") => {
    setEditing(a);
    setForm(
      a === "new"
        ? { ...EMPTY_FORM, crew_label: crewFilter !== "all" ? crewFilter : "" }
        : { crew_label: a.crew_label, crew_ids: a.crew_ids ?? [], platform: a.platform, scheduled_at: toDatetimeLocal(a.scheduled_at), title: a.title, url: a.url ?? "", status: a.status, memo: a.memo ?? "" }
    );
  };

  const handleSave = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const isNew = editing === "new";
      const res = await fetch(isNew ? "/api/admin/external-activities" : `/api/admin/external-activities/${editing.id}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : "" }),
      });
      const result = await res.json();
      if (result.success) {
        setEditing(null);
        fetchAll();
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (a: Activity) => {
    if (!confirm(`"${a.title}" 활동을 삭제하시겠습니까?`)) return;
    try {
      const res = await fetch(`/api/admin/external-activities/${a.id}`, { method: "DELETE" });
      const result = await res.json();
      if (result.success) fetchAll();
      else alert(result.error ?? "삭제에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  // 크루 공유용 엑셀 — 고객 개인정보는 애초에 동기화되지 않으므로 포함될 수 없음
  const handleExcel = async () => {
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();
    const actRows = monthActivities.map((a) => {
      const s = statsOf(ordersOf(a));
      return {
        "방송일시": new Date(a.scheduled_at).toLocaleString("ko-KR"),
        "크루": a.crew_label,
        "출연크루": crewNames(a),
        "플랫폼": PLATFORM_LABEL[a.platform] ?? a.platform,
        "제목": a.title,
        "링크": a.url ?? "",
        "상태": STATUS_LABEL[a.status] ?? a.status,
        "주문수": s.count,
        "주문합계": s.total,
        "입금완료금액": s.paidTotal,
        "미입금건": s.unpaid,
        "발송대기건": s.unshipped,
        "메모": a.memo ?? "",
      };
    });
    const crewRows = byCrew.map((c) => ({ "크루": c.label, "주문수": c.count, "주문합계": c.total, "입금완료금액": c.paidTotal, "미입금건": c.unpaid, "발송대기건": c.unshipped, "단가미입력건": c.noPrice }));
    const orderRows = monthOrders.map((o) => ({
      "접수일시": o.submitted_at ? new Date(o.submitted_at).toLocaleString("ko-KR") : "",
      "크루": o.crew_label,
      "방송날짜": o.broadcast_date ?? "",
      "상품명": o.product_name ?? "",
      "수량": o.quantity_text ?? "",
      "옵션": o.option_text ?? "",
      "단가": o.unit_price ?? "",
      "합계": o.total ?? "",
      "입금확인": o.paid ? "O" : "",
      "발송": o.shipped ? "O" : "",
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(actRows), "외부활동");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(crewRows), "크루별집계");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(orderRows), "주문내역");
    XLSX.writeFile(wb, `외부활동_${crewFilter === "all" ? "전체" : crewFilter}_${month}.xlsx`);
  };

  const set = (k: Exclude<keyof typeof EMPTY_FORM, "crew_ids">) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">
          크루 외부 활동{" "}
          <span style={{ fontSize: "0.9rem", fontWeight: 500, color: "#9ca3af" }}>({monthActivities.length}건)</span>
        </h1>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <input type="month" className="admin-input" style={{ width: "auto" }} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="조회 월" />
          <select className="admin-select" style={{ width: "auto" }} value={crewFilter} onChange={(e) => setCrewFilter(e.target.value)} aria-label="크루 필터">
            <option value="all">전체 크루</option>
            {crewLabels.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          <button className="admin-btn admin-btn-secondary admin-btn-sm" onClick={handleExcel} disabled={loading}>📥 엑셀 다운로드</button>
          <button className="admin-btn admin-btn-primary admin-btn-sm" onClick={() => openForm("new")}>+ 활동 등록</button>
        </div>
      </div>

      <p style={{ margin: "0 0 1rem", fontSize: "0.8rem", color: "#6b7280" }}>
        구글시트 마지막 동기화:{" "}
        {lastSyncedAt ? <b>{new Date(lastSyncedAt).toLocaleString("ko-KR")}</b> : <b style={{ color: "#b45309" }}>아직 주문 데이터가 없거나 시트가 연결되지 않았습니다</b>}
        {" · "}시트 주문은 10분마다 자동 반영되며 고객 이름·연락처·주소는 가져오지 않습니다.
        {unmatchedCount > 0 && <span style={{ color: "#b45309" }}> · 일정이 등록되지 않은 방송날짜의 주문 {unmatchedCount}건</span>}
      </p>

      {byCrew.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>크루 (구글폼)</th><th>주문</th><th>주문합계</th><th>입금완료</th><th>미입금</th><th>발송대기</th><th>단가 미입력</th></tr>
              </thead>
              <tbody>
                {byCrew.map((c) => (
                  <tr key={c.label}>
                    <td style={{ fontWeight: 700 }}>{c.label}</td>
                    <td>{c.count}건</td>
                    <td>{won(c.total)}</td>
                    <td style={{ color: "#15803d", fontWeight: 700 }}>{won(c.paidTotal)}</td>
                    <td>{c.unpaid}건</td>
                    <td>{c.unshipped}건</td>
                    <td style={{ color: c.noPrice ? "#b45309" : undefined }}>{c.noPrice}건</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="admin-card">
        <div className="admin-table-wrap">
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</div>
          ) : monthActivities.length === 0 ? (
            <div className="admin-empty">
              <div className="admin-empty-icon">📅</div>
              <p className="admin-empty-title">이 달에 등록된 외부 활동이 없습니다</p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr><th>방송일시</th><th>크루</th><th>플랫폼</th><th>제목</th><th>상태</th><th>주문</th><th>입금완료</th><th>미입금</th><th>발송대기</th><th>관리</th></tr>
              </thead>
              <tbody>
                {monthActivities.map((a) => {
                  const s = statsOf(ordersOf(a));
                  const st = STATUS_STYLE[a.status] ?? STATUS_STYLE.canceled;
                  return (
                    <tr key={a.id}>
                      <td style={{ fontSize: "0.8rem", whiteSpace: "nowrap" }}>{new Date(a.scheduled_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" })}</td>
                      <td style={{ fontSize: "0.82rem", fontWeight: 700 }}>
                        {a.crew_label}
                        {a.crew_ids.length > 0 && <div style={{ fontSize: "0.72rem", fontWeight: 500, color: "#6b7280" }}>{crewNames(a)}</div>}
                      </td>
                      <td style={{ fontSize: "0.8rem" }}>{PLATFORM_LABEL[a.platform] ?? a.platform}</td>
                      <td style={{ maxWidth: 240, fontSize: "0.85rem" }}>
                        {a.url ? <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: "#2563eb" }}>{a.title}</a> : a.title}
                        {a.memo && <div style={{ fontSize: "0.72rem", color: "#9ca3af", whiteSpace: "pre-wrap" }}>{a.memo}</div>}
                      </td>
                      <td>
                        <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 9999, fontSize: "0.75rem", fontWeight: 700, background: st.bg, color: st.fg }}>
                          {STATUS_LABEL[a.status] ?? a.status}
                        </span>
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>{s.count}건 · {won(s.total)}</td>
                      <td style={{ fontSize: "0.82rem", color: "#15803d", fontWeight: 700 }}>{won(s.paidTotal)}</td>
                      <td style={{ fontSize: "0.82rem" }}>{s.unpaid}건</td>
                      <td style={{ fontSize: "0.82rem" }}>{s.unshipped}건</td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem" }}>
                          <button onClick={() => openForm(a)} className="admin-btn admin-btn-secondary admin-btn-sm">수정</button>
                          <button onClick={() => handleDelete(a)} className="admin-btn admin-btn-sm" style={{ borderColor: "#ef4444", color: "#ef4444", backgroundColor: "#fef2f2", fontSize: "0.72rem" }}>삭제</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editing && (
        <div className="admin-modal-overlay">
          <div className="admin-modal-container" style={{ maxWidth: 560 }}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">{editing === "new" ? "외부 활동 등록" : "외부 활동 수정"}</h2>
              <button onClick={() => setEditing(null)} className="admin-modal-close-btn" aria-label="닫기">✕</button>
            </div>
            <div className="admin-modal-body" style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <div className="admin-field">
                <label className="admin-label admin-label-required" htmlFor="ea-label">구글폼 크루 이름</label>
                <input id="ea-label" className="admin-input" list="ea-labels" value={form.crew_label} onChange={(e) => { const v = e.target.value; const prev = activities.find((x) => x.crew_label === v); setForm((f) => ({ ...f, crew_label: v, crew_ids: editing === "new" && prev ? prev.crew_ids : f.crew_ids })); }} placeholder="예: 핸썸언니 라이브" />
                <datalist id="ea-labels">{crewLabels.map((l) => <option key={l} value={l} />)}</datalist>
                <p className="admin-input-hint">구글폼 &quot;크루선택&quot; 항목과 글자까지 똑같아야 시트 주문이 연결됩니다.</p>
              </div>
              <div className="admin-field">
                <span className="admin-label">출연 크루 (공동 방송이면 모두 선택)</span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem 1rem" }}>
                  {crews.map((c) => (
                    <label key={c.id} style={{ display: "flex", alignItems: "center", gap: "0.3rem", fontSize: "0.85rem", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={form.crew_ids.includes(c.id)}
                        onChange={(e) => setForm((f) => ({ ...f, crew_ids: e.target.checked ? [...f.crew_ids, c.id] : f.crew_ids.filter((x) => x !== c.id) }))}
                      />
                      {c.nickname || c.name} ({c.name})
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                <div className="admin-field">
                  <label className="admin-label admin-label-required" htmlFor="ea-platform">플랫폼</label>
                  <select id="ea-platform" className="admin-select" value={form.platform} onChange={set("platform")}>
                    {Object.entries(PLATFORM_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
                <div className="admin-field">
                  <label className="admin-label admin-label-required" htmlFor="ea-status">상태</label>
                  <select id="ea-status" className="admin-select" value={form.status} onChange={set("status")}>
                    {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              </div>
              <div className="admin-field">
                <label className="admin-label admin-label-required" htmlFor="ea-at">방송 일시</label>
                <input id="ea-at" type="datetime-local" className="admin-input" value={form.scheduled_at} onChange={set("scheduled_at")} />
              </div>
              <div className="admin-field">
                <label className="admin-label admin-label-required" htmlFor="ea-title">제목·내용</label>
                <input id="ea-title" className="admin-input" value={form.title} onChange={set("title")} placeholder="예: 겨울 니트 라이브" maxLength={200} />
              </div>
              <div className="admin-field">
                <label className="admin-label" htmlFor="ea-url">방송 링크</label>
                <input id="ea-url" className="admin-input" value={form.url} onChange={set("url")} placeholder="https://" />
              </div>
              <div className="admin-field">
                <label className="admin-label" htmlFor="ea-memo">메모</label>
                <textarea id="ea-memo" className="admin-textarea" rows={3} value={form.memo} onChange={set("memo")} maxLength={2000} />
              </div>
            </div>
            <div className="admin-modal-footer">
              <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setEditing(null)}>취소</button>
              <button type="button" className="admin-btn admin-btn-primary" onClick={handleSave} disabled={saving}>{saving ? "저장 중..." : "저장"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
