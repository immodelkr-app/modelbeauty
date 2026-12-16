"use client";

// ============================================================
// /admin/staff — 부계정 만들기·비밀번호 변경·삭제 (관리자 전용)
// ============================================================

import { useCallback, useEffect, useState } from "react";

interface Staff {
  id: string;
  loginId: string;
  createdAt: string;
  lastSignInAt: string | null;
}

const fmt = (s: string) => new Date(s).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });

export default function AdminStaffPage() {
  const [items, setItems] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await (await fetch("/api/admin/staff")).json();
      if (d.success) setItems(d.data);
      else setMsg(d.error);
    } catch {
      setMsg("목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function send(url: string, method: string, done: string, body?: object) {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      const d = await res.json();
      setMsg(d.success ? done : d.error);
      if (d.success) await load();
      return d.success as boolean;
    } catch {
      setMsg("네트워크 오류가 발생했습니다.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (await send("/api/admin/staff", "POST", `부계정 "${loginId}"을(를) 만들었습니다.`, { loginId, password })) {
      setLoginId("");
      setPassword("");
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (await send(`/api/admin/staff/${editId}`, "PATCH", "비밀번호를 변경했습니다.", { password: newPassword })) {
      setEditId(null);
      setNewPassword("");
    }
  }

  return (
    <div>
      <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-card-header">
          <h2 className="admin-card-title">부계정 만들기</h2>
        </div>
        <form onSubmit={create} style={{ padding: "1.25rem 1.5rem 1.5rem" }}>
          <div className="admin-form-grid">
            <div className="admin-field">
              <label className="admin-label" htmlFor="staff-id">아이디</label>
              <input id="staff-id" className="admin-input" value={loginId} autoComplete="off" autoCapitalize="none"
                onChange={(e) => setLoginId(e.target.value.toLowerCase())}
                placeholder="영문 소문자·숫자·_ 4~20자" pattern="[a-z0-9_]{4,20}" required />
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor="staff-pw">비밀번호</label>
              <input id="staff-pw" type="password" className="admin-input" value={password} autoComplete="new-password"
                onChange={(e) => setPassword(e.target.value)} placeholder="8자 이상" minLength={8} required />
            </div>
          </div>
          <p className="admin-input-hint" style={{ marginTop: "0.75rem" }}>
            대시보드·상품·주문·개인결제·라이브 관리를 보고 등록·수정할 수 있습니다. 상품·방송 삭제, 전체 회원 알림 발송, 배송비 설정은 할 수 없습니다.
            <br />
            로그인 주소: <strong>/login?mode=admin</strong>
          </p>
          <button className="admin-btn admin-btn-primary" style={{ marginTop: "1rem" }} disabled={busy}>부계정 만들기</button>
        </form>
      </div>

      {msg && <p role="status" style={{ margin: "0 0 1rem", fontWeight: 600 }}>{msg}</p>}

      <div className="admin-card">
        <div className="admin-card-header">
          <h2 className="admin-card-title">부계정 목록</h2>
        </div>
        {loading ? (
          <p style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</p>
        ) : items.length === 0 ? (
          <div className="admin-empty">
            <div className="admin-empty-title">아직 만든 부계정이 없습니다</div>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>아이디</th><th>생성일</th><th>마지막 로그인</th><th>관리</th></tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600 }}>{s.loginId}</td>
                    <td>{fmt(s.createdAt)}</td>
                    <td>{s.lastSignInAt ? fmt(s.lastSignInAt) : "-"}</td>
                    <td>
                      {editId === s.id ? (
                        <form onSubmit={changePassword} style={{ display: "flex", gap: "0.375rem" }}>
                          <input type="password" className="admin-input" aria-label={`${s.loginId} 새 비밀번호`} value={newPassword}
                            autoComplete="new-password" onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="새 비밀번호 (8자 이상)" minLength={8} required autoFocus />
                          <button className="admin-btn admin-btn-primary admin-btn-sm" disabled={busy}>저장</button>
                          <button type="button" className="admin-btn admin-btn-secondary admin-btn-sm" onClick={() => setEditId(null)}>닫기</button>
                        </form>
                      ) : (
                        <div style={{ display: "flex", gap: "0.375rem" }}>
                          <button className="admin-btn admin-btn-secondary admin-btn-sm"
                            onClick={() => { setEditId(s.id); setNewPassword(""); }}>비밀번호 변경</button>
                          <button className="admin-btn admin-btn-danger admin-btn-sm" disabled={busy}
                            onClick={() => {
                              if (confirm(`부계정 "${s.loginId}"을(를) 삭제할까요? 바로 접속이 차단됩니다.`))
                                send(`/api/admin/staff/${s.id}`, "DELETE", "부계정을 삭제했습니다.");
                            }}>삭제</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
