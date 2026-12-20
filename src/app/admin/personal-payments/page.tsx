"use client";

// ============================================================
// /admin/personal-payments — 개인결제 링크 만들기·복사·현황
// ============================================================

import { useCallback, useEffect, useState } from "react";

interface PersonalPayment {
  id: string;
  title: string;
  amount: number;
  point_ratio: number;
  point_amount: number;
  admin_memo: string | null;
  status: "pending" | "paid" | "canceled";
  customer_name: string | null;
  customer_phone: string | null;
  address: string | null;
  delivery_memo: string | null;
  payment_method: string | null;
  paid_at: string | null;
  created_at: string;
}

const STATUS_LABEL = { pending: "결제대기", paid: "결제완료", canceled: "취소" } as const;
const STATUS_COLOR = { pending: "#d97706", paid: "#16a34a", canceled: "#9ca3af" } as const;
const fmt = (s: string) => new Date(s).toLocaleString("ko-KR", { dateStyle: "short", timeStyle: "short" });

export default function AdminPersonalPaymentsPage() {
  const [items, setItems] = useState<PersonalPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ title: "", amount: "", pointRatio: 0, adminMemo: "" });
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/personal-payments");
    const d = await res.json();
    if (d.success) setItems(d.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const linkOf = (id: string) => `${window.location.origin}/pay/${id}`;

  async function copy(id: string) {
    await navigator.clipboard.writeText(linkOf(id));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/admin/personal-payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, amount: Number(form.amount.replace(/\D/g, "")) }),
    });
    const d = await res.json();
    setSaving(false);
    if (!d.success) return alert(d.error);
    setForm({ title: "", amount: "", pointRatio: 0, adminMemo: "" });
    await load();
    copy(d.data.id);
  }

  async function cancel(id: string) {
    if (!confirm("이 결제 링크를 취소할까요? 취소하면 고객이 결제할 수 없습니다.")) return;
    const res = await fetch(`/api/admin/personal-payments/${id}`, { method: "PATCH" });
    const d = await res.json();
    if (!d.success) alert(d.error);
    load();
  }

  return (
    <div>
      <div className="admin-card" style={{ marginBottom: "1.5rem" }}>
        <div className="admin-card-header">
          <h2 className="admin-card-title">개인결제 링크 만들기</h2>
        </div>
        <form onSubmit={create} style={{ padding: "1.25rem 1.5rem 1.5rem" }}>
          <div className="admin-form-grid admin-form-grid-3">
            <div className="admin-field">
              <label className="admin-label" htmlFor="pp-title">결제명 (고객에게 보이는 이름)</label>
              <input
                id="pp-title"
                className="admin-input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="예: SOGO 니트 2벌 + 추가 배송비"
                maxLength={100}
                required
              />
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor="pp-amount">금액 (원)</label>
              <input
                id="pp-amount"
                className="admin-input"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                inputMode="numeric"
                placeholder="59000"
                required
              />
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor="pp-pointRatio">포인트 사용 한도</label>
              <select
                id="pp-pointRatio"
                className="admin-input"
                value={form.pointRatio}
                onChange={(e) => setForm({ ...form, pointRatio: Number(e.target.value) })}
              >
                <option value={0}>사용 안 함 (카드만)</option>
                <option value={30}>결제금액의 30%까지</option>
                <option value={50}>결제금액의 50%까지</option>
                <option value={100}>전액 가능</option>
              </select>
            </div>
            <div className="admin-field">
              <label className="admin-label" htmlFor="pp-adminMemo">관리자 메모 (고객에겐 안 보임, 선택)</label>
              <input
                id="pp-adminMemo"
                className="admin-input"
                value={form.adminMemo}
                onChange={(e) => setForm({ ...form, adminMemo: e.target.value })}
                placeholder="예: 12/14 라이브 김○○님 요청"
                maxLength={500}
              />
            </div>
          </div>
          <button className="admin-btn admin-btn-primary" style={{ marginTop: "1.25rem" }} disabled={saving}>
            {saving ? "만드는 중..." : "링크 만들기 (자동 복사)"}
          </button>
        </form>
      </div>

      <div className="admin-card">
        <div className="admin-card-header">
          <h2 className="admin-card-title">개인결제 내역</h2>
        </div>
        {loading ? (
          <p style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</p>
        ) : items.length === 0 ? (
          <div className="admin-empty">
            <div className="admin-empty-icon">💳</div>
            <div className="admin-empty-title">아직 만든 결제 링크가 없습니다</div>
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>생성일</th>
                  <th>결제명 / 메모</th>
                  <th>금액</th>
                  <th>상태</th>
                  <th>결제자 / 배송지</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmt(p.created_at)}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      {p.admin_memo && <div style={{ fontSize: "0.8rem", color: "#888" }}>{p.admin_memo}</div>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {p.amount.toLocaleString()}원
                      {p.status === "paid" && p.point_amount > 0 ? (
                        <div style={{ fontSize: "0.75rem", color: "#888" }}>
                          카드 {(p.amount - p.point_amount).toLocaleString()}원 + {p.point_amount.toLocaleString()}P
                        </div>
                      ) : (
                        p.point_ratio > 0 && <div style={{ fontSize: "0.75rem", color: "#888" }}>포인트 {p.point_ratio}%까지</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap", color: STATUS_COLOR[p.status], fontWeight: 700 }}>
                      {STATUS_LABEL[p.status]}
                      {p.paid_at && <div style={{ fontSize: "0.75rem", color: "#888", fontWeight: 400 }}>{fmt(p.paid_at)}</div>}
                    </td>
                    <td style={{ fontSize: "0.85rem" }}>
                      {p.status === "paid" ? (
                        <>
                          <div>{p.customer_name} · {p.customer_phone}</div>
                          <div>{p.address}</div>
                          {p.delivery_memo && <div style={{ color: "#888" }}>메모: {p.delivery_memo}</div>}
                        </>
                      ) : (
                        <span style={{ color: "#aaa" }}>-</span>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {p.status === "pending" && (
                        <>
                          <button className="admin-btn admin-btn-primary" onClick={() => copy(p.id)}>
                            {copiedId === p.id ? "복사됨 ✓" : "링크 복사"}
                          </button>{" "}
                          <button className="admin-btn admin-btn-secondary" onClick={() => cancel(p.id)}>
                            취소
                          </button>
                        </>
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
