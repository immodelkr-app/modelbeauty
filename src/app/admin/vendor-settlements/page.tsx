"use client";

import { useState, useEffect, useCallback } from "react";

interface VendorSettlement {
  id: string;
  yearMonth: string;
  vendorId: string;
  vendorName: string;
  contactName: string;
  contactPhone: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  totalSales: number;
  totalPayout: number;
  liveSales: number;
  livePayout: number;
  payoutStatus: "pending" | "paid" | "withheld";
  note: string | null;
  createdAt: string;
}

const STATUS_LABEL: Record<string, string> = {
  pending: "⏳ 대기",
  paid: "✅ 지급완료",
  withheld: "⛔ 보류",
};
const STATUS_COLOR: Record<string, { bg: string; color: string }> = {
  pending: { bg: "#fef9c3", color: "#854d0e" },
  paid: { bg: "#dcfce7", color: "#15803d" },
  withheld: { bg: "#fee2e2", color: "#dc2626" },
};

interface Detail {
  lines: { orderedAt: string; channel: "live" | "shop"; productName: string; quantity: number; sales: number; payout: number }[];
  external: { title: string; scheduled_at: string; vendor_payout: number; deposit_used: number }[];
}
const won = (n: number) => `${n.toLocaleString()}원`;
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });

function getYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export default function VendorSettlementsPage() {
  const [yearMonth, setYearMonth] = useState(getYearMonth());
  const [settlements, setSettlements] = useState<VendorSettlement[]>([]);
  const [loading, setLoading] = useState(false);
  const [calculating, setCalculating] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // 업체별 상세 (업체 화면 /partner 정산 탭과 같은 내용). 외부 방송만 있는 업체도 고를 수 있게 전체 업체 목록 사용
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [detailVendor, setDetailVendor] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    fetch("/api/admin/vendors").then((r) => r.json()).then((j) => j.success && setVendors(j.data));
  }, []);
  useEffect(() => {
    setDetail(null);
    if (!detailVendor) return;
    fetch(`/api/admin/vendor-settlements/detail?yearMonth=${yearMonth}&vendorId=${detailVendor}`)
      .then((r) => r.json())
      .then((j) => (j.success ? setDetail(j.data) : alert(j.error ?? "상세를 불러오지 못했습니다.")));
  }, [detailVendor, yearMonth]);

  const fetchSettlements = useCallback(async (ym: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/vendor-settlements?yearMonth=${ym}`);
      const result = await res.json();
      if (result.success) {
        setSettlements(result.data.settlements ?? []);
        setSelectedIds([]);
      } else {
        alert(result.error ?? "정산 데이터를 불러오는 데 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchSettlements(yearMonth); }, [yearMonth, fetchSettlements]);

  const handleCalculate = async () => {
    if (!confirm(`${yearMonth} 업체 정산 데이터를 계산하시겠습니까?\n기존 데이터가 덮어씌워집니다.`)) return;
    setCalculating(true);
    try {
      const res = await fetch("/api/admin/vendor-settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ yearMonth }),
      });
      const result = await res.json();
      if (result.success) {
        alert(`✅ ${result.message}`);
        fetchSettlements(yearMonth);
      } else {
        alert(result.error ?? "계산에 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setCalculating(false);
    }
  };

  const handleStatusChange = async (status: string) => {
    if (selectedIds.length === 0) { alert("변경할 항목을 선택해 주세요."); return; }
    if (!confirm(`선택한 ${selectedIds.length}개 업체 정산 상태를 "${STATUS_LABEL[status]}"으로 변경하시겠습니까?`)) return;
    try {
      const res = await fetch("/api/admin/vendor-settlements", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selectedIds, status }),
      });
      const result = await res.json();
      if (result.success) {
        alert("✅ 지급 상태가 변경되었습니다.");
        fetchSettlements(yearMonth);
      } else {
        alert(result.error ?? "상태 변경에 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAll = () => {
    setSelectedIds(selectedIds.length === settlements.length ? [] : settlements.map((s) => s.id));
  };

  const totalSales = settlements.reduce((s, x) => s + x.totalSales, 0);
  const totalPayout = settlements.reduce((s, x) => s + x.totalPayout, 0);

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">업체 정산</h1>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <input
            type="month"
            value={yearMonth}
            onChange={(e) => setYearMonth(e.target.value)}
            className="admin-input"
            style={{ width: "auto", padding: "0.4rem 0.75rem" }}
          />
          <button
            onClick={handleCalculate}
            className="admin-btn admin-btn-primary"
            disabled={calculating}
          >
            {calculating ? "⏳ 계산 중..." : "🔄 정산 계산 실행"}
          </button>
        </div>
      </div>

      {/* 요약 카드 */}
      {settlements.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "1rem", marginBottom: "1.5rem" }}>
          <div className="admin-stat-card">
            <div className="admin-stat-label">업체 수</div>
            <div className="admin-stat-value">{settlements.length}개</div>
          </div>
          <div className="admin-stat-card">
            <div className="admin-stat-label">총 매출 (업체 상품)</div>
            <div className="admin-stat-value" style={{ color: "#2563eb" }}>
              {totalSales.toLocaleString()}원
            </div>
          </div>
          <div className="admin-stat-card">
            <div className="admin-stat-label">업체 지급 합계</div>
            <div className="admin-stat-value" style={{ color: "#dc2626" }}>
              {totalPayout.toLocaleString()}원
            </div>
          </div>
        </div>
      )}

      {/* 일괄 상태 변경 */}
      {selectedIds.length > 0 && (
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", marginBottom: "0.75rem", padding: "0.5rem 0.75rem", background: "#eff6ff", borderRadius: 8, border: "1px solid #bfdbfe" }}>
          <span style={{ fontSize: "0.875rem", fontWeight: 600, color: "#1e40af" }}>
            {selectedIds.length}개 선택됨
          </span>
          <span style={{ color: "#93c5fd" }}>|</span>
          <span style={{ fontSize: "0.8125rem", color: "#374151" }}>상태 변경:</span>
          <button onClick={() => handleStatusChange("paid")} className="admin-btn admin-btn-sm" style={{ background: "#dcfce7", color: "#15803d", border: "1px solid #86efac" }}>✅ 지급완료</button>
          <button onClick={() => handleStatusChange("withheld")} className="admin-btn admin-btn-sm" style={{ background: "#fee2e2", color: "#dc2626", border: "1px solid #fca5a5" }}>⛔ 보류</button>
          <button onClick={() => handleStatusChange("pending")} className="admin-btn admin-btn-secondary admin-btn-sm">⏳ 대기</button>
        </div>
      )}

      <div className="admin-card">
        <div className="admin-table-wrap">
          {loading ? (
            <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</div>
          ) : settlements.length === 0 ? (
            <div className="admin-empty">
              <div className="admin-empty-icon">📊</div>
              <p className="admin-empty-title">{yearMonth} 업체 정산 데이터 없음</p>
              <p className="admin-empty-desc">
                &quot;정산 계산 실행&quot; 버튼을 눌러 해당 월의 정산을 계산하세요.<br />
                (구매확정된 앱 라이브·쇼핑몰 주문이 있어야 데이터가 생성됩니다. 외부 방송은 방송 직후 입금이라 제외)
              </p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>
                    <input type="checkbox" checked={selectedIds.length === settlements.length} onChange={toggleAll} />
                  </th>
                  <th>업체명</th>
                  <th>담당자</th>
                  <th>정산 계좌</th>
                  <th style={{ textAlign: "right" }}>총 매출 (라이브 / 쇼핑몰)</th>
                  <th style={{ textAlign: "right" }}>지급액 (라이브 / 쇼핑몰)</th>
                  <th style={{ textAlign: "right" }}>MB 기여</th>
                  <th>지급 상태</th>
                </tr>
              </thead>
              <tbody>
                {settlements.map((s) => {
                  const mbContrib = s.totalSales - s.totalPayout;
                  const col = STATUS_COLOR[s.payoutStatus] ?? STATUS_COLOR.pending;
                  return (
                    <tr key={s.id} onClick={() => setDetailVendor(s.vendorId)} style={{ cursor: "pointer", background: detailVendor === s.vendorId ? "#eff6ff" : undefined }} title="눌러서 상세 보기">
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleSelect(s.id)}
                        />
                      </td>
                      <td style={{ fontWeight: 700 }}>{s.vendorName}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{s.contactName}</div>
                        <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>{s.contactPhone}</div>
                      </td>
                      <td style={{ fontSize: "0.78rem" }}>
                        <div>{s.bankName}</div>
                        <div style={{ color: "#6b7280" }}>{s.accountHolder} / {s.accountNumber.slice(0, 4)}****</div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }}>
                        {s.totalSales.toLocaleString()}원
                        <div style={{ fontSize: "0.72rem", color: "#6b7280", fontWeight: 400 }}>
                          {s.liveSales.toLocaleString()} / {(s.totalSales - s.liveSales).toLocaleString()}
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: "#dc2626" }}>
                        {s.totalPayout.toLocaleString()}원
                        <div style={{ fontSize: "0.72rem", color: "#6b7280", fontWeight: 400 }}>
                          {s.livePayout.toLocaleString()} / {(s.totalPayout - s.livePayout).toLocaleString()}
                        </div>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 700, color: mbContrib >= 0 ? "#15803d" : "#dc2626" }}>
                        {mbContrib.toLocaleString()}원
                      </td>
                      <td>
                        <span style={{
                          display: "inline-block", padding: "3px 8px", borderRadius: 9999,
                          fontSize: "0.75rem", fontWeight: 700,
                          background: col.bg, color: col.color,
                        }}>
                          {STATUS_LABEL[s.payoutStatus]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {/* 업체별 상세 */}
      <div className="admin-card" style={{ marginTop: "1.5rem", padding: "1rem" }}>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          <h2 style={{ fontWeight: 700, fontSize: "1rem" }}>업체별 상세 ({yearMonth})</h2>
          <select className="admin-filter-select" value={detailVendor} onChange={(e) => setDetailVendor(e.target.value)}>
            <option value="">업체 선택 (표의 줄을 눌러도 됩니다)</option>
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        {!detailVendor ? null : !detail ? (
          <p style={{ color: "#9ca3af" }}>불러오는 중...</p>
        ) : (
          <div style={{ display: "grid", gap: "1rem" }}>
            <div>
              <h3 style={{ fontWeight: 600, marginBottom: "0.5rem" }}>
                이번 달 정산 내역 — 구매확정 주문 {detail.lines.length}건 · 정산액 {won(detail.lines.reduce((a, l) => a + l.payout, 0))}
              </h3>
              {detail.lines.length === 0 ? <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>구매확정된 주문이 없습니다.</p> : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead><tr><th>주문일</th><th>구분</th><th>상품</th><th>수량</th><th style={{ textAlign: "right" }}>판매액</th><th style={{ textAlign: "right" }}>정산액</th></tr></thead>
                    <tbody>
                      {detail.lines.map((l, i) => (
                        <tr key={i}>
                          <td>{day(l.orderedAt)}</td>
                          <td>{l.channel === "live" ? "앱 라이브" : "쇼핑몰"}</td>
                          <td>{l.productName}</td>
                          <td>{l.quantity}</td>
                          <td style={{ textAlign: "right" }}>{won(l.sales)}</td>
                          <td style={{ textAlign: "right", fontWeight: 700 }}>{won(l.payout)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p style={{ fontSize: "0.75rem", color: "#9ca3af", marginTop: "0.25rem" }}>
                현재 주문·상품 공급가 기준 계산입니다. 입금완료 처리된 정산 금액은 위 표가 기준입니다.
              </p>
            </div>
            <div>
              <h3 style={{ fontWeight: 600, marginBottom: "0.5rem" }}>
                이번 달 입금완료 (외부 방송) — {detail.external.length}건 · {won(detail.external.reduce((a, x) => a + x.vendor_payout - x.deposit_used, 0))}
              </h3>
              {detail.external.length === 0 ? <p style={{ color: "#9ca3af", fontSize: "0.875rem" }}>완료 처리되고 업체 지급액이 적힌 외부 방송이 없습니다.</p> : (
                <div className="admin-table-wrap">
                  <table className="admin-table">
                    <thead><tr><th>방송일</th><th>방송</th><th style={{ textAlign: "right" }}>공급가 입금액</th></tr></thead>
                    <tbody>
                      {detail.external.map((x, i) => (
                        <tr key={i}>
                          <td>{day(x.scheduled_at)}</td>
                          <td>{x.title}</td>
                          <td style={{ textAlign: "right", fontWeight: 700 }}>
                              {won(x.vendor_payout - x.deposit_used)}
                              {x.deposit_used > 0 && <div style={{ fontSize: "0.72rem", fontWeight: 400, color: "#6b7280" }}>공급가 {won(x.vendor_payout)} - 예치금 {won(x.deposit_used)}</div>}
                            </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
