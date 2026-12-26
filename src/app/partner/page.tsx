"use client";

// ============================================================
// /partner — 입점업체 센터: 본인 상품 등록(관리자 승인제)·정산 조회
// ============================================================

import { useCallback, useEffect, useState } from "react";
import MultiImageUploader, { type UploadedImage } from "@/components/admin/MultiImageUploader";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface Product {
  id: string;
  name: string;
  description: string | null;
  content: string | null;
  base_price: number;
  sale_price: number | null;
  stock_quantity: number;
  images: { url: string }[] | null;
  is_active: boolean;
  approval_status: "pending" | "approved" | "rejected";
  reject_reason: string | null;
  created_at: string;
}
interface SettlementData {
  settlement: { total_sales: number; total_payout: number; live_sales: number; live_payout: number; payout_status: string } | null;
  lines: { orderedAt: string; channel: "live" | "shop"; productName: string; quantity: number; sales: number; payout: number }[];
  external: { title: string; scheduled_at: string; vendor_payout: number; deposit_used: number }[];
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const date = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
const STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: "승인대기", cls: "admin-badge-yellow" },
  rejected: { label: "반려", cls: "admin-badge-red" },
};
const PAYOUT: Record<string, string> = { pending: "정산 대기", paid: "입금완료", withheld: "보류" };
// 저장된 상세 content(<img> 나열)에서 이미지 URL을 다시 꺼낸다
const detailImageUrls = (content: string | null) => [...(content ?? "").matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const toImages = (urls: string[]): UploadedImage[] => urls.map((url) => ({ url, alt: "" }));
const EMPTY = { name: "", description: "", basePrice: "", salePrice: "", stockQuantity: "", images: [] as UploadedImage[], detailImages: [] as UploadedImage[] };

export default function PartnerPage() {
  const [vendorName, setVendorName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"products" | "settlements">("products");
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [yearMonth, setYearMonth] = useState(thisMonth());
  const [settle, setSettle] = useState<SettlementData | null>(null);

  const loadProducts = useCallback(async () => {
    const res = await fetch("/api/partner/products");
    const json = await res.json();
    if (!json.success) return setError(json.error);
    setVendorName(json.vendor.name);
    setProducts(json.data);
  }, []);
  useEffect(() => { loadProducts(); }, [loadProducts]);

  useEffect(() => {
    if (tab !== "settlements") return;
    setSettle(null);
    fetch(`/api/partner/settlements?yearMonth=${yearMonth}`).then((r) => r.json()).then((j) => (j.success ? setSettle(j.data) : setError(j.error)));
  }, [tab, yearMonth]);

  const openForm = (p: Product | "new") => {
    setEditing(p);
    setForm(p === "new" ? EMPTY : {
      name: p.name, description: p.description ?? "", basePrice: String(p.base_price), salePrice: p.sale_price == null ? "" : String(p.sale_price),
      stockQuantity: String(p.stock_quantity), images: toImages((p.images ?? []).map((i) => i.url)), detailImages: toImages(detailImageUrls(p.content)),
    });
  };

  const send = async (url: string, method: string, body: object) => {
    setSaving(true);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!json.success) { alert(json.error ?? "저장하지 못했습니다."); return false; }
      await loadProducts();
      return true;
    } catch {
      alert("네트워크 오류가 발생했습니다.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = { ...form, images: form.images.map((i) => i.url), detailImages: form.detailImages.map((i) => i.url) };
    const ok = editing === "new" ? await send("/api/partner/products", "POST", body) : await send(`/api/partner/products/${(editing as Product).id}`, "PATCH", body);
    if (ok) {
      alert("등록 신청했습니다. 관리자 승인 후 판매가 시작됩니다.");
      setEditing(null);
    }
  };

  const logout = async () => {
    await createSupabaseBrowserClient().auth.signOut();
    window.location.href = "/login?mode=admin";
  };

  if (error) {
    return (
      <div style={{ maxWidth: 480, margin: "4rem auto", padding: "1.5rem", textAlign: "center" }}>
        <p style={{ marginBottom: "1rem" }}>{error}</p>
        <button className="admin-btn admin-btn-secondary" onClick={logout}>다른 계정으로 로그인</button>
      </div>
    );
  }

  const s = settle?.settlement;
  const externalTotal = (settle?.external ?? []).reduce((a, x) => a + x.vendor_payout - x.deposit_used, 0);

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "1.25rem 1rem 4rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
        <h1 style={{ fontSize: "1.25rem", fontWeight: 800 }}>🏢 {vendorName || "입점업체"} 센터</h1>
        <button className="admin-btn admin-btn-secondary admin-btn-sm" onClick={logout}>로그아웃</button>
      </div>

      <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
        {(["products", "settlements"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`admin-btn ${tab === t ? "admin-btn-primary" : "admin-btn-secondary"}`}>
            {t === "products" ? "🛍️ 상품" : "📊 정산"}
          </button>
        ))}
      </div>

      {tab === "products" && !editing && (
        <div className="admin-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "1rem" }}>
            <span style={{ color: "#6b7280", fontSize: "0.875rem" }}>등록한 상품은 관리자 승인 후 판매됩니다.</span>
            <button className="admin-btn admin-btn-primary" onClick={() => openForm("new")}>+ 상품 등록</button>
          </div>
          <div className="admin-table-wrap">
            {products.length === 0 ? (
              <div className="admin-empty"><p className="admin-empty-title">등록한 상품이 없습니다</p></div>
            ) : (
              <table className="admin-table">
                <thead><tr><th>상품</th><th>가격</th><th>재고</th><th>상태</th><th>관리</th></tr></thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td style={{ fontWeight: 600 }}>
                        {p.name}
                        {p.approval_status === "rejected" && p.reject_reason && (
                          <div style={{ fontSize: "0.75rem", color: "#dc2626", fontWeight: 400 }}>반려 사유: {p.reject_reason}</div>
                        )}
                      </td>
                      <td>{won(p.sale_price ?? p.base_price)}</td>
                      <td>
                        {p.approval_status === "approved" ? (
                          <input type="number" min={0} defaultValue={p.stock_quantity} className="admin-input" style={{ width: 90 }}
                            onBlur={(e) => { if (Number(e.target.value) !== p.stock_quantity) send(`/api/partner/products/${p.id}`, "PATCH", { stockQuantity: Number(e.target.value) }); }} />
                        ) : p.stock_quantity}
                      </td>
                      <td>
                        {p.approval_status === "approved" ? (
                          <span className={`admin-badge ${p.is_active ? "admin-badge-green" : "admin-badge-gray"}`}>{p.is_active ? "판매중" : "판매중지"}</span>
                        ) : <span className={`admin-badge ${STATUS[p.approval_status].cls}`}>{STATUS[p.approval_status].label}</span>}
                      </td>
                      <td>
                        {p.approval_status === "approved" ? (
                          <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={saving}
                            onClick={() => confirm(p.is_active ? "판매를 중지할까요?" : "판매를 다시 시작할까요?") && send(`/api/partner/products/${p.id}`, "PATCH", { isActive: !p.is_active })}>
                            {p.is_active ? "판매중지" : "판매재개"}
                          </button>
                        ) : <button className="admin-btn admin-btn-secondary admin-btn-sm" onClick={() => openForm(p)}>수정</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <p style={{ padding: "0.75rem 1rem", fontSize: "0.75rem", color: "#9ca3af" }}>
            판매 중인 상품은 재고와 판매중지만 바꿀 수 있습니다. 가격·내용 변경은 관리자에게 요청해주세요.
          </p>
        </div>
      )}

      {tab === "products" && editing && (
        <form onSubmit={submit} className="admin-card" style={{ padding: "1.25rem", display: "grid", gap: "1rem" }}>
          <h2 style={{ fontWeight: 700 }}>{editing === "new" ? "상품 등록" : "상품 수정 (다시 승인 요청)"}</h2>
          <label className="admin-label">상품명 *
            <input className="admin-input" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.75rem" }}>
            <label className="admin-label">정가 *
              <input className="admin-input" type="number" min={0} required value={form.basePrice} onChange={(e) => setForm({ ...form, basePrice: e.target.value })} />
            </label>
            <label className="admin-label">판매가 (할인 시)
              <input className="admin-input" type="number" min={0} value={form.salePrice} onChange={(e) => setForm({ ...form, salePrice: e.target.value })} />
            </label>
            <label className="admin-label">재고
              <input className="admin-input" type="number" min={0} value={form.stockQuantity} onChange={(e) => setForm({ ...form, stockQuantity: e.target.value })} />
            </label>
          </div>
          <label className="admin-label">간단 설명
            <textarea className="admin-input" rows={3} maxLength={2000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div>
            <div className="admin-label">대표 이미지 * (첫 장이 썸네일)</div>
            <MultiImageUploader images={form.images} onChange={(images) => setForm({ ...form, images })} />
          </div>
          <div>
            <div className="admin-label">상세페이지 이미지 (위에서부터 순서대로)</div>
            <MultiImageUploader images={form.detailImages} onChange={(detailImages) => setForm({ ...form, detailImages })} />
          </div>
          <p style={{ fontSize: "0.75rem", color: "#9ca3af" }}>옵션(색상·용량 등)이 있으면 간단 설명에 적어주세요. 관리자가 승인할 때 등록합니다.</p>
          <div style={{ display: "flex", gap: "0.5rem", justifyContent: "flex-end" }}>
            <button type="button" className="admin-btn admin-btn-secondary" onClick={() => setEditing(null)}>취소</button>
            <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>{saving ? "저장 중..." : "승인 요청"}</button>
          </div>
        </form>
      )}

      {tab === "settlements" && (
        <>
          <input type="month" value={yearMonth} onChange={(e) => setYearMonth(e.target.value)} className="admin-input" style={{ width: "auto", marginBottom: "1rem" }} />
          {!settle ? <p style={{ color: "#9ca3af" }}>불러오는 중...</p> : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "1rem", marginBottom: "1rem" }}>
                <div className="admin-stat-card">
                  <div className="admin-stat-label">이번 달 정산 내역 {s && `· ${PAYOUT[s.payout_status] ?? s.payout_status}`}</div>
                  <div className="admin-stat-value">{s ? won(s.total_payout) : "집계 전"}</div>
                  {s && (
                    <div style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>
                      앱 라이브 {won(s.live_payout)} · 쇼핑몰 {won(s.total_payout - s.live_payout)} (판매액 {won(s.total_sales)})
                    </div>
                  )}
                </div>
                <div className="admin-stat-card">
                  <div className="admin-stat-label">이번 달 입금완료 (외부 방송)</div>
                  <div className="admin-stat-value">{won(externalTotal)}</div>
                  <div style={{ fontSize: "0.8rem", color: "#6b7280", marginTop: "0.25rem" }}>방송 {settle.external.length}건 · 방송 직후 입금</div>
                </div>
              </div>

              <div className="admin-card" style={{ marginBottom: "1rem" }}>
                <h3 style={{ padding: "1rem 1rem 0", fontWeight: 700 }}>정산 상세 (구매확정 주문)</h3>
                <p style={{ padding: "0.25rem 1rem 0", fontSize: "0.75rem", color: "#9ca3af" }}>
                  구매확정(배송완료 7일 후)된 주문만 포함됩니다. 정산 금액은 관리자가 월 정산을 확정하면 위에 표시됩니다.
                </p>
                <div className="admin-table-wrap">
                  {settle.lines.length === 0 ? <div className="admin-empty"><p className="admin-empty-title">구매확정된 주문이 없습니다</p></div> : (
                    <table className="admin-table">
                      <thead><tr><th>주문일</th><th>구분</th><th>상품</th><th>수량</th><th style={{ textAlign: "right" }}>판매액</th><th style={{ textAlign: "right" }}>정산액</th></tr></thead>
                      <tbody>
                        {settle.lines.map((l, i) => (
                          <tr key={i}>
                            <td>{date(l.orderedAt)}</td>
                            <td>{l.channel === "live" ? "앱 라이브" : "쇼핑몰"}</td>
                            <td>{l.productName}</td>
                            <td>{l.quantity}</td>
                            <td style={{ textAlign: "right" }}>{won(l.sales)}</td>
                            <td style={{ textAlign: "right", fontWeight: 700 }}>{won(l.payout)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              <div className="admin-card">
                <h3 style={{ padding: "1rem 1rem 0", fontWeight: 700 }}>입금완료 내역 (외부 방송)</h3>
                <div className="admin-table-wrap">
                  {settle.external.length === 0 ? <div className="admin-empty"><p className="admin-empty-title">이번 달 외부 방송 입금 내역이 없습니다</p></div> : (
                    <table className="admin-table">
                      <thead><tr><th>방송일</th><th>방송</th><th style={{ textAlign: "right" }}>공급가 입금액</th></tr></thead>
                      <tbody>
                        {settle.external.map((x, i) => (
                          <tr key={i}>
                            <td>{date(x.scheduled_at)}</td>
                            <td>{x.title}</td>
                            <td style={{ textAlign: "right", fontWeight: 700 }}>
                              {won(x.vendor_payout - x.deposit_used)}
                              {x.deposit_used > 0 && <div style={{ fontSize: "0.72rem", fontWeight: 400, color: "#6b7280" }}>공급가 {won(x.vendor_payout)} - 예치금 {won(x.deposit_used)}</div>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
