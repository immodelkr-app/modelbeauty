"use client";

// 크루 홈 맨 위 공지: 확인 전에는 위에 뜨고, 확인하면 아래 "크루 공지"로 옮겨진다 (최근 1건은 제목이 보이고 나머지는 지난 공지로 접힌다)

import { useCallback, useEffect, useState } from "react";
import { NOTICE_READ_EVENT, type MyNotice } from "@/lib/crew-notice";

const box: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", marginBottom: "0.75rem", color: "#111827" };
const summary: React.CSSProperties = { cursor: "pointer", fontWeight: 700, overflowWrap: "anywhere" };
const text: React.CSSProperties = { margin: "0.6rem 0 0", fontSize: "0.95rem", lineHeight: 1.6, whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const line: React.CSSProperties = { marginTop: "0.6rem", paddingTop: "0.6rem", borderTop: "1px solid #e5e7eb" };
const date: React.CSSProperties = { fontWeight: 400, fontSize: "0.8rem", color: "#6b7280", whiteSpace: "nowrap" };
const day = (s: string) => new Date(s).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });

export default function CrewNotices() {
  const [notices, setNotices] = useState<MyNotice[]>([]);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await (await fetch("/api/crew/notices")).json();
      if (r.success) setNotices(r.data);
      setFailed(!r.success);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const confirmRead = async (id: string) => {
    setSaving(id);
    try {
      const r = await (await fetch("/api/crew/notices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })).json();
      if (!r.success) return alert(r.error);
      setNotices((list) => list.map((n) => (n.id === id ? { ...n, isNew: false } : n)));
      window.dispatchEvent(new Event(NOTICE_READ_EVENT));
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(null);
    }
  };

  if (failed) return <p role="alert" style={{ ...box, margin: "0 0 0.75rem" }}>공지를 불러오지 못했습니다. <button onClick={load} style={{ border: 0, background: "none", color: "#be185d", fontWeight: 700, fontSize: "1rem", padding: "0.5rem", cursor: "pointer" }}>다시 시도</button></p>;

  const fresh = notices.filter((n) => n.isNew).sort((a, b) => Number(b.important) - Number(a.important));
  const past = notices.filter((n) => !n.isNew);
  const row = (n: MyNotice) => (
    <details key={n.id} style={line}>
      <summary style={{ ...summary, fontWeight: 600 }}>{n.title} <span style={date}>{day(n.created_at)}</span></summary>
      <p style={text}>{n.body}</p>
    </details>
  );
  return (
    <section aria-label="공지">
      {fresh.map((n) => (
        <details key={n.id} open={n.important} style={{ ...box, ...(n.important ? { background: "#fff1f2", border: "2px solid #e11d48" } : {}) }}>
          <summary style={summary}>{n.important ? "🚨 중요 · " : "📢 "}{n.title} <span style={date}>{day(n.created_at)}</span></summary>
          <p style={text}>{n.body}</p>
          <button onClick={() => confirmRead(n.id)} disabled={saving === n.id} style={{ width: "100%", minHeight: 48, marginTop: "0.8rem", border: 0, borderRadius: 12, background: "#be185d", color: "#fff", fontSize: "1rem", fontWeight: 700, cursor: "pointer" }}>{saving === n.id ? "처리 중..." : "확인했어요"}</button>
        </details>
      ))}
      {past.length > 0 && (
        <div style={box}>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>📢 크루 공지</h2>
          {row(past[0])}
          {past.length > 1 && (
            <details style={line}>
              <summary style={{ ...summary, fontWeight: 600, fontSize: "0.9rem", color: "#6b7280" }}>지난 공지 {past.length - 1}건</summary>
              {past.slice(1).map(row)}
            </details>
          )}
        </div>
      )}
    </section>
  );
}
