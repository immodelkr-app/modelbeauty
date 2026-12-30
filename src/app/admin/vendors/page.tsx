"use client";

import { feeOrPayRate } from "@/lib/vendor-settlement";
import { useState, useEffect, useCallback } from "react";

interface Vendor {
  id: string;
  name: string;
  business_number: string | null;
  representative_name: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  default_cost_type: "rate" | "fixed";
  default_cost_rate: number;
  default_cost_price: number;
  note: string | null;
  is_active: boolean;
  issues_tax_invoice: boolean;
  supply_vat_included: boolean;
  solo_cash_rate: number | null;
  solo_card_rate: number | null;
  created_at: string;
  auth_user_id: string | null;
}

const EMPTY_FORM = {
  name: "",
  businessNumber: "",
  representativeName: "",
  contactName: "",
  contactPhone: "",
  contactEmail: "",
  bankName: "",
  accountNumber: "",
  accountHolder: "",
  defaultCostType: "rate" as "rate" | "fixed",
  feeRate: "", // 수수료율(%). 저장할 때 업체 지급률로 바꾼다
  defaultCostPrice: 0,
  note: "",
  isActive: true,
  issuesTaxInvoice: false,
  supplyVatIncluded: false,
  soloCashRate: "",
  soloCardRate: "",
};

export default function AdminVendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const fetchVendors = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/vendors");
      const result = await res.json();
      if (result.success) setVendors(result.data ?? []);
      else alert(result.error ?? "업체 목록을 불러올 수 없습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchVendors(); }, [fetchVendors]);

  const openRegister = () => {
    setEditingVendor(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (v: Vendor) => {
    setEditingVendor(v);
    setForm({
      name: v.name,
      businessNumber: v.business_number ?? "",
      representativeName: v.representative_name ?? "",
      contactName: v.contact_name ?? "",
      contactPhone: v.contact_phone ?? "",
      contactEmail: v.contact_email ?? "",
      bankName: v.bank_name ?? "",
      accountNumber: v.account_number ?? "",
      accountHolder: v.account_holder ?? "",
      defaultCostType: v.default_cost_type,
      feeRate: Number(v.default_cost_rate) > 0 ? String(feeOrPayRate(v.default_cost_rate)) : "",
      defaultCostPrice: v.default_cost_price ?? 0,
      note: v.note ?? "",
      isActive: v.is_active,
      issuesTaxInvoice: v.issues_tax_invoice,
      supplyVatIncluded: v.supply_vat_included,
      soloCashRate: v.solo_cash_rate?.toString() ?? "",
      soloCardRate: v.solo_card_rate?.toString() ?? "",
    });
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { alert("업체명은 필수입니다."); return; }

    setSubmitting(true);
    try {
      const url = editingVendor ? `/api/admin/vendors/${editingVendor.id}` : "/api/admin/vendors";
      const method = editingVendor ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, defaultCostRate: form.defaultCostType === "rate" ? feeOrPayRate(form.feeRate) : 0 }),
      });
      const result = await res.json();
      if (result.success) {
        setShowModal(false);
        fetchVendors();
        alert(editingVendor ? "✅ 업체 정보가 수정되었습니다." : "✅ 업체가 등록되었습니다.");
      } else {
        alert(result.error ?? "요청 처리에 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (vendor: Vendor) => {
    if (!confirm(`"${vendor.name}" 업체를 삭제하시겠습니까?\n연결된 상품이 있으면 삭제가 거부됩니다.`)) return;
    try {
      const res = await fetch(`/api/admin/vendors/${vendor.id}`, { method: "DELETE" });
      const result = await res.json();
      if (result.success) { fetchVendors(); alert("✅ 업체가 삭제되었습니다."); }
      else alert(result.error ?? "삭제에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  // 업체 전용 화면(/partner) 로그인 계정 — 아이디·비밀번호는 업체에 따로 전달
  const handleAccount = async (vendor: Vendor) => {
    const call = async (method: string, body?: object) => {
      const res = await fetch(`/api/admin/vendors/${vendor.id}/account`, {
        method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body),
      });
      const result = await res.json();
      if (!result.success) alert(result.error ?? "처리에 실패했습니다.");
      return result.success as boolean;
    };
    try {
      if (!vendor.auth_user_id) {
        const loginId = prompt(`"${vendor.name}" 업체 로그인 아이디 (영문 소문자·숫자·_ 4~20자)`)?.trim();
        if (!loginId) return;
        const password = prompt("비밀번호 (8자 이상)");
        if (!password) return;
        if (await call("POST", { loginId, password })) {
          alert(`✅ 계정을 만들었습니다.\n업체에 아래 정보를 전달하세요.\n\n로그인: ${window.location.origin}/login?mode=admin\n아이디: ${loginId}`);
          fetchVendors();
        }
        return;
      }
      const action = prompt(`"${vendor.name}" 계정\n1 = 비밀번호 재설정\n2 = 계정 삭제`)?.trim();
      if (action === "1") {
        const password = prompt("새 비밀번호 (8자 이상)");
        if (password && (await call("PATCH", { password }))) alert("✅ 비밀번호를 바꿨습니다.");
      } else if (action === "2" && confirm("계정을 삭제하면 업체가 더 이상 로그인할 수 없습니다. 상품·정산 기록은 남습니다.")) {
        if (await call("DELETE")) fetchVendors();
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  const setF = (key: keyof typeof EMPTY_FORM, value: any) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">
          업체 관리{" "}
          <span style={{ fontSize: "0.9rem", fontWeight: 500, color: "#9ca3af" }}>
            ({vendors.length}개 등록됨)
          </span>
        </h1>
        <button onClick={openRegister} className="admin-btn admin-btn-primary">
          ＋ 신규 업체 등록
        </button>
      </div>

      <div className="admin-card">
        <div className="admin-table-wrap">
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</div>
          ) : vendors.length === 0 ? (
            <div className="admin-empty">
              <div className="admin-empty-icon">🏢</div>
              <p className="admin-empty-title">등록된 업체가 없습니다</p>
              <p className="admin-empty-desc">아임모델 라이브(자사) 및 입점 업체를 등록해 주세요.</p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>업체명</th>
                  <th>사업자번호</th>
                  <th>담당자</th>
                  <th>연락처</th>
                  <th>이메일</th>
                  <th>기본 공급 방식</th>
                  <th>정산 은행</th>
                  <th>상태</th>
                  <th>등록일</th>
                  <th>관리</th>
                </tr>
              </thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.id}>
                    <td style={{ fontWeight: 600 }}>{v.name}</td>
                    <td className="admin-text-mono" style={{ fontSize: "0.8rem" }}>
                      {v.business_number ?? "—"}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{v.contact_name ?? "—"}</div>
                      {v.representative_name && v.representative_name !== v.contact_name && (
                        <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>대표: {v.representative_name}</div>
                      )}
                    </td>
                    <td className="admin-text-mono">{v.contact_phone ?? "—"}</td>
                    <td style={{ fontSize: "0.8rem" }}>{v.contact_email ?? "—"}</td>
                    <td>
                      {v.default_cost_type === "rate" ? (
                        <span style={{ color: "#2563eb", fontWeight: 700 }}>
                          {Number(v.default_cost_rate) > 0 ? `수수료 ${feeOrPayRate(v.default_cost_rate)}%` : "수수료 미입력"}
                        </span>
                      ) : (
                        <span style={{ color: "#7c3aed", fontWeight: 700 }}>
                          공급가 {(v.default_cost_price ?? 0).toLocaleString()}원
                        </span>
                      )}
                      {v.issues_tax_invoice && <div style={{ fontSize: "0.72rem", color: "#6b7280" }}>계산서 발급{v.supply_vat_included && " · 부가세 포함"}</div>}
                    </td>
                    <td style={{ fontSize: "0.8rem" }}>
                      {v.bank_name ? `${v.bank_name} / ${v.account_holder ?? ""}` : "—"}
                    </td>
                    <td>
                      <span style={{
                        display: "inline-block", padding: "2px 8px", borderRadius: 9999,
                        fontSize: "0.75rem", fontWeight: 700,
                        background: v.is_active ? "#dcfce7" : "#f3f4f6",
                        color: v.is_active ? "#15803d" : "#6b7280",
                      }}>
                        {v.is_active ? "활성" : "비활성"}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                      {new Date(v.created_at).toLocaleDateString("ko-KR")}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "0.35rem" }}>
                        <button
                          onClick={() => openEdit(v)}
                          className="admin-btn admin-btn-secondary admin-btn-sm"
                        >
                          ✏️ 수정
                        </button>
                        <button
                          onClick={() => handleAccount(v)}
                          className="admin-btn admin-btn-secondary admin-btn-sm"
                          title="업체 전용 화면 로그인 계정"
                        >
                          {v.auth_user_id ? "🔑 계정" : "➕ 계정 발급"}
                        </button>
                        <button
                          onClick={() => handleDelete(v)}
                          className="admin-btn admin-btn-sm"
                          style={{ borderColor: "#ef4444", color: "#ef4444", backgroundColor: "#fef2f2", fontSize: "0.72rem" }}
                        >
                          🗑️ 삭제
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* 등록/수정 모달 */}
      {showModal && (
        <div className="admin-modal-overlay">
          <div className="admin-modal-container" style={{ maxWidth: 680 }}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">
                {editingVendor ? "✏️ 업체 정보 수정" : "＋ 신규 업체 등록"}
              </h2>
              <button onClick={() => setShowModal(false)} className="admin-modal-close-btn">✕</button>
            </div>
            <form onSubmit={handleSubmit} className="admin-form">
              <div className="admin-modal-body" style={{ display: "flex", flexDirection: "column", gap: "1rem", flex: 1, overflowY: "auto", paddingRight: "6px" }}>

                {/* 업체 기본 정보 */}
                <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.75rem 1rem" }}>
                  <div style={{ fontWeight: 700, fontSize: "0.8125rem", color: "#374151", marginBottom: "0.75rem" }}>🏢 업체 기본 정보</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                    <div className="admin-field" style={{ gridColumn: "1/-1" }}>
                      <label className="admin-label admin-label-required">업체명</label>
                      <input className="admin-input" value={form.name} onChange={e => setF("name", e.target.value)} required placeholder="예) ㈜코스맥스, 아임모델 라이브(자사)" />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">사업자등록번호</label>
                      <input className="admin-input" value={form.businessNumber} onChange={e => setF("businessNumber", e.target.value)} placeholder="000-00-00000" />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">대표자명</label>
                      <input className="admin-input" value={form.representativeName} onChange={e => setF("representativeName", e.target.value)} placeholder="대표자 이름" />
                    </div>
                  </div>
                </div>

                {/* 담당자 정보 */}
                <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.75rem 1rem" }}>
                  <div style={{ fontWeight: 700, fontSize: "0.8125rem", color: "#374151", marginBottom: "0.75rem" }}>👤 담당자 정보 (대표자와 다를 경우 별도 입력)</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                    <div className="admin-field">
                      <label className="admin-label">담당자명</label>
                      <input className="admin-input" value={form.contactName} onChange={e => setF("contactName", e.target.value)} placeholder="담당자 이름" />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">담당자 연락처</label>
                      <input className="admin-input" value={form.contactPhone} onChange={e => setF("contactPhone", e.target.value)} placeholder="010-0000-0000" />
                    </div>
                    <div className="admin-field" style={{ gridColumn: "1/-1" }}>
                      <label className="admin-label">담당자 이메일</label>
                      <input className="admin-input" type="email" value={form.contactEmail} onChange={e => setF("contactEmail", e.target.value)} placeholder="contact@company.com" />
                    </div>
                  </div>
                </div>

                {/* 기본 공급 조건 */}
                <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.75rem 1rem" }}>
                  <div style={{ fontWeight: 700, fontSize: "0.8125rem", color: "#374151", marginBottom: "0.75rem" }}>💰 기본 거래 조건 (상품 등록·방송 등록 시 기본값으로 사용)</div>
                  <div className="admin-field">
                    <label className="admin-label">공급 방식</label>
                    <div style={{ display: "flex", gap: "1rem", marginTop: "0.25rem" }}>
                      <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
                        <input type="radio" name="costType" value="rate" checked={form.defaultCostType === "rate"} onChange={() => setF("defaultCostType", "rate")} />
                        <span>수수료율 (판매가의 %)</span>
                      </label>
                      <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", cursor: "pointer" }}>
                        <input type="radio" name="costType" value="fixed" checked={form.defaultCostType === "fixed"} onChange={() => setF("defaultCostType", "fixed")} />
                        <span>고정 공급가 (금액)</span>
                      </label>
                    </div>
                  </div>
                  {form.defaultCostType === "rate" ? (
                    <div className="admin-field" style={{ marginTop: "0.5rem" }}>
                      <label className="admin-label" htmlFor="vendor-fee">수수료율 (%)</label>
                      <input className="admin-input" id="vendor-fee" type="number" required min={0} max={99.9} step={0.1} placeholder="예: 30" value={form.feeRate} onChange={e => setF("feeRate", e.target.value)} style={{ maxWidth: 160 }} />
                      <p style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: 4 }}>
                        {form.feeRate ? `10만원 판매 시 업체에 ${(feeOrPayRate(form.feeRate) * 1000).toLocaleString()}원 지급. ` : ""}방송에서 이 브랜드를 고르면 자동 입력됩니다.
                      </p>
                    </div>
                  ) : (
                    <div className="admin-field" style={{ marginTop: "0.5rem" }}>
                      <label className="admin-label">기본 고정 공급가 (원)</label>
                      <input className="admin-input" type="number" min={0} value={form.defaultCostPrice} onChange={e => setF("defaultCostPrice", parseInt(e.target.value, 10) || 0)} style={{ maxWidth: 160 }} />
                      <p style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: 4 }}>
                        상품 등록 시 이 값이 자동 입력됩니다. 상품별로 개별 조정 가능합니다.
                      </p>
                    </div>
                  )}
                  <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", marginTop: "0.75rem", cursor: "pointer" }}>
                    <input type="checkbox" checked={form.issuesTaxInvoice} onChange={e => setF("issuesTaxInvoice", e.target.checked)} style={{ marginTop: 3 }} />
                    <span>
                      <span style={{ fontWeight: 600, fontSize: "0.875rem" }}>세금계산서 발급 업체</span>
                      <span style={{ display: "block", fontSize: "0.75rem", color: "#6b7280" }}>공급가에 부가세가 따로 붙으면 수수료율도 부가세까지 뺀 값으로 넣어주세요. (예: 30% → 23%) 이 업체의 지난 방송까지 모두 부가세 공제를 반영해 수익을 계산합니다.</span>
                    </span>
                  </label>
                  {form.issuesTaxInvoice && (
                    <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", margin: "0.5rem 0 0 1.5rem", cursor: "pointer" }}>
                      <input type="checkbox" checked={form.supplyVatIncluded} onChange={e => setF("supplyVatIncluded", e.target.checked)} style={{ marginTop: 3 }} />
                      <span>
                        <span style={{ fontWeight: 600, fontSize: "0.875rem" }}>공급가에 부가세 포함</span>
                        <span style={{ display: "block", fontSize: "0.75rem", color: "#6b7280" }}>공급가에 부가세가 따로 붙으면 체크하지 마세요.</span>
                      </span>
                    </label>
                  )}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "0.75rem" }}>
                    {([["soloCashRate", "단독 방송 이체 주문 크루 비율 (%)"], ["soloCardRate", "단독 방송 카드 주문 크루 비율 (%)"]] as const).map(([k, text]) => (
                      <div key={k} className="admin-field">
                        <label className="admin-label" htmlFor={`vendor-${k}`}>{text}</label>
                        <input className="admin-input" id={`vendor-${k}`} type="number" min={0} max={100} step="0.01" placeholder="비우면 공통 설정" value={form[k]} onChange={e => setF(k, e.target.value)} style={{ maxWidth: 160 }} />
                      </div>
                    ))}
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: 4 }}>새로 등록하는 방송부터 적용됩니다. 비우면 크루 방송 매출의 공통 비율을 씁니다. 부가세가 따로 붙는 업체는 이체 비율을 비우면 총 수수료의 65%로 계산합니다.</p>
                </div>

                {/* 정산 계좌 */}
                <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8, padding: "0.75rem 1rem" }}>
                  <div style={{ fontWeight: 700, fontSize: "0.8125rem", color: "#374151", marginBottom: "0.75rem" }}>🏦 정산 계좌 정보</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                    <div className="admin-field">
                      <label className="admin-label">정산 은행</label>
                      <input className="admin-input" value={form.bankName} onChange={e => setF("bankName", e.target.value)} placeholder="예) 신한은행" />
                    </div>
                    <div className="admin-field">
                      <label className="admin-label">예금주</label>
                      <input className="admin-input" value={form.accountHolder} onChange={e => setF("accountHolder", e.target.value)} placeholder="예금주명" />
                    </div>
                    <div className="admin-field" style={{ gridColumn: "1/-1" }}>
                      <label className="admin-label">계좌번호</label>
                      <input className="admin-input" value={form.accountNumber} onChange={e => setF("accountNumber", e.target.value)} placeholder="000-000-000000" />
                    </div>
                  </div>
                </div>

                {/* 메모 + 활성 */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "0.75rem", alignItems: "start" }}>
                  <div className="admin-field">
                    <label className="admin-label">메모</label>
                    <textarea className="admin-textarea" value={form.note} onChange={e => setF("note", e.target.value)} rows={2} placeholder="계약 조건, 특이사항 등" />
                  </div>
                  <div className="admin-field" style={{ paddingTop: "1.6rem" }}>
                    <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", cursor: "pointer", userSelect: "none" }}>
                      <input type="checkbox" checked={form.isActive} onChange={e => setF("isActive", e.target.checked)} />
                      <span style={{ fontWeight: 600, fontSize: "0.875rem" }}>활성</span>
                    </label>
                  </div>
                </div>

              </div>
              <div className="admin-modal-footer">
                <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setShowModal(false)}>취소</button>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={submitting}>
                  {submitting ? "저장 중..." : editingVendor ? "수정 완료" : "업체 등록"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
