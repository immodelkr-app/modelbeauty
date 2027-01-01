"use client";

// /admin/crew-notices — 크루 공지 올리기, 확인 현황, 안 본 크루에게 다시 알리기

import { useCallback, useEffect, useState } from "react";
import type { CrewNotice } from "@/lib/crew-notice";

type Notice = CrewNotice & { active: boolean; total: number; unread: string[] };
const EMPTY = { title: "", body: "", important: false, crew_ids: null as string[] | null, ends_on: "", push: true };
const check: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, marginRight: "1rem", cursor: "pointer" };

export default function AdminCrewNoticesPage() {
  const [crews, setCrews] = useState<{ id: string; name: string }[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await (await fetch("/api/admin/crew-notices")).json();
      if (r.success) {
        setCrews(r.data.crews);
        setNotices(r.data.notices);
      } else setMsg(r.error);
    } catch {
      setMsg("공지를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // 성공하면 응답 data, 실패하면 null
  async function send(url: string, method: string, body: object) {
    setBusy(true);
    setMsg("");
    try {
      const r = await (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!r.success) {
        setMsg(r.error);
        return null;
      }
      await load();
      return r.data ?? {};
    } catch {
      setMsg("네트워크 오류가 발생했습니다.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setEditId(null);
    setForm(EMPTY);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const data = await send("/api/admin/crew-notices", editId ? "PATCH" : "POST", { ...form, ...(editId ? { id: editId } : {}) });
    if (!data) return;
    const p = data.push;
    setMsg(`공지를 ${editId ? "수정했습니다" : "올렸습니다"}.${!p ? "" : p.error ? " 앱 알림은 보내지 못했습니다. 아래 목록에서 다시 보내주세요." : ` 앱 알림 ${p.sent}/${p.total}명 도착${p.sent < p.total ? " (앱이 없거나 알림을 끈 크루는 받지 못합니다)" : ""}`}`);
    close();
  }

  async function remind(n: Notice, via: "push" | "sms") {
    if (!confirm(`아직 확인하지 않은 ${n.unread.join(", ")}에게 ${via === "sms" ? "문자를 보낼까요? 문자 비용이 듭니다." : "앱 알림을 다시 보낼까요?"}`)) return;
    const d = await send(`/api/admin/crew-notices/${n.id}/remind`, "POST", { via });
    if (d) setMsg(`${via === "sms" ? "문자" : "앱 알림"} ${d.sent}/${d.total}명에게 보냈습니다.`);
  }

  return (
    <div>
      <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-card-header"><h2 className="admin-card-title">{editId ? "공지 수정" : "공지 올리기"}</h2></div>
        <form onSubmit={submit} style={{ padding: "1.25rem 1.5rem 1.5rem", display: "grid", gap: "1rem" }}>
          <div className="admin-field">
            <label className="admin-label" htmlFor="cn-title">제목</label>
            <input id="cn-title" className="admin-input" value={form.title} maxLength={100} required onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="admin-field">
            <label className="admin-label" htmlFor="cn-body">내용</label>
            <textarea id="cn-body" className="admin-input" style={{ minHeight: 140 }} value={form.body} maxLength={3000} required onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </div>
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="admin-label">받는 크루</legend>
            <label style={check}><input type="checkbox" checked={!form.crew_ids} onChange={(e) => setForm({ ...form, crew_ids: e.target.checked ? null : [] })} />전체 (새로 들어오는 크루 포함)</label>
            {form.crew_ids && crews.map((c) => (
              <label key={c.id} style={check}>
                <input type="checkbox" checked={form.crew_ids!.includes(c.id)} onChange={(e) => setForm({ ...form, crew_ids: e.target.checked ? [...form.crew_ids!, c.id] : form.crew_ids!.filter((x) => x !== c.id) })} />{c.name}
              </label>
            ))}
          </fieldset>
          <div className="admin-field">
            <label className="admin-label" htmlFor="cn-end">게시 종료일 (선택)</label>
            <input id="cn-end" type="date" className="admin-input" style={{ maxWidth: 220 }} value={form.ends_on} onChange={(e) => setForm({ ...form, ends_on: e.target.value })} />
            <p className="admin-input-hint">비우면 크루가 확인할 때까지 맨 위에 뜹니다. 종료일이 지나면 지난 공지로 옮겨집니다.</p>
          </div>
          <div>
            <label style={check}><input type="checkbox" checked={form.important} onChange={(e) => setForm({ ...form, important: e.target.checked })} />🚨 중요 공지</label>
            <label style={check}><input type="checkbox" checked={form.push} onChange={(e) => setForm({ ...form, push: e.target.checked })} />앱 알림도 보내기</label>
          </div>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <button className="admin-btn admin-btn-primary" disabled={busy}>{busy ? "처리 중..." : editId ? "수정 저장" : "공지 올리기"}</button>
            {editId && <button type="button" className="admin-btn admin-btn-secondary" onClick={close}>취소</button>}
          </div>
        </form>
      </div>

      {msg && <p role="status" style={{ margin: "0 0 1rem", fontWeight: 600 }}>{msg}</p>}

      <div className="admin-card">
        <div className="admin-card-header"><h2 className="admin-card-title">올린 공지</h2></div>
        {loading ? <p style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>불러오는 중...</p>
          : notices.length === 0 ? <div className="admin-empty"><div className="admin-empty-title">아직 올린 공지가 없습니다</div></div>
          : notices.map((n) => (
            <article key={n.id} style={{ padding: "1rem 1.5rem", borderTop: "1px solid #e5e7eb" }}>
              <h3 style={{ margin: 0, fontSize: "1rem", overflowWrap: "anywhere" }}>{n.important && "🚨 "}{n.title}</h3>
              <p style={{ margin: "0.25rem 0", fontSize: "0.82rem", color: "#6b7280" }}>
                {new Date(n.created_at).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" })} · {n.crew_ids ? "선택한 크루" : "전체 크루"}{n.ends_on && ` · ${n.ends_on}까지`}{!n.active && " · 게시 종료"}
              </p>
              <p style={{ margin: "0.5rem 0", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{n.body}</p>
              <p style={{ margin: "0.5rem 0", fontWeight: 700 }}>확인 {n.total - n.unread.length}/{n.total}명{n.unread.length > 0 && <span style={{ fontWeight: 400, color: "#b45309" }}> · 아직 안 봄: {n.unread.join(", ")}</span>}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.375rem" }}>
                {n.active && n.unread.length > 0 && (
                  <>
                    <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={busy} onClick={() => remind(n, "push")}>🔔 안 본 크루에게 앱 알림</button>
                    <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={busy} onClick={() => remind(n, "sms")}>💬 안 본 크루에게 문자</button>
                  </>
                )}
                <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={busy} onClick={() => {
                  setEditId(n.id);
                  // 삭제된 크루는 선택에서 뺀다 (화면에 없어 해제할 수 없으므로)
                  setForm({ title: n.title, body: n.body, important: n.important, crew_ids: n.crew_ids && n.crew_ids.filter((id) => crews.some((c) => c.id === id)), ends_on: n.ends_on ?? "", push: false });
                  window.scrollTo({ top: 0 });
                }}>수정</button>
                <button className="admin-btn admin-btn-danger admin-btn-sm" disabled={busy} onClick={async () => {
                  if (!confirm(`"${n.title}" 공지를 삭제할까요? 크루 화면에서도 사라집니다.`)) return;
                  if (await send("/api/admin/crew-notices", "DELETE", { id: n.id })) {
                    setMsg("공지를 삭제했습니다.");
                    if (editId === n.id) close();
                  }
                }}>삭제</button>
              </div>
            </article>
          ))}
      </div>
    </div>
  );
}
