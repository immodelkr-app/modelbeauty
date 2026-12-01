"use client";

// 관리자 > 상품 관리 상단 — 쇼핑몰 전체 배송 설정 (기본 택배사·배송비·무료배송 기준)

import { useEffect, useState } from "react";
import { CARRIER_CODES } from "@/lib/sweettracker";
import { SHIPPING_DEFAULT, parseShipping } from "@/lib/shipping";

export default function ShippingSettingsPanel() {
  const [form, setForm] = useState({ carrierCode: SHIPPING_DEFAULT.carrierCode, fee: "", freeThreshold: "" });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch("/api/admin/settings")
      .then((r) => r.json())
      .then((res) => {
        const s = parseShipping(res.success ? res.data?.shipping : null);
        setForm({ carrierCode: s.carrierCode, fee: String(s.fee), freeThreshold: String(s.freeThreshold) });
      })
      .catch(() => setMsg("설정을 불러오지 못했습니다."))
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    const fee = Number(form.fee.replace(/,/g, ""));
    const freeThreshold = Number(form.freeThreshold.replace(/,/g, "") || 0);
    if (!Number.isSafeInteger(fee) || fee < 0 || !Number.isSafeInteger(freeThreshold) || freeThreshold < 0) {
      setMsg("배송비·무료배송 기준은 0 이상의 숫자로 입력해주세요.");
      return;
    }
    setSaving(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: "shipping", value: { carrierCode: form.carrierCode, fee, freeThreshold } }),
      });
      const result = await res.json();
      setMsg(result.success ? "저장했습니다. 장바구니·결제·상품 상세에 바로 반영됩니다." : result.error ?? "저장에 실패했습니다.");
    } catch {
      setMsg("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="admin-card" style={{ marginBottom: "1rem" }}>
      <div className="admin-card-header">
        <h2 className="admin-card-title">🚚 배송 설정 (전체 상품 공통)</h2>
        <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-end", flexWrap: "wrap" }}>
          <label style={{ fontSize: "0.78rem", color: "#6b7280" }}>
            기본 택배사
            <select className="admin-input" value={form.carrierCode} onChange={set("carrierCode")} disabled={!loaded} style={{ display: "block", marginTop: 2 }}>
              {Object.entries(CARRIER_CODES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <label style={{ fontSize: "0.78rem", color: "#6b7280" }}>
            배송비(원)
            <input className="admin-input" inputMode="numeric" value={form.fee} onChange={set("fee")} disabled={!loaded} style={{ display: "block", marginTop: 2, width: 110 }} />
          </label>
          <label style={{ fontSize: "0.78rem", color: "#6b7280" }}>
            무료배송 기준(원 이상, 0=없음)
            <input className="admin-input" inputMode="numeric" value={form.freeThreshold} onChange={set("freeThreshold")} disabled={!loaded} style={{ display: "block", marginTop: 2, width: 150 }} />
          </label>
          <button className="admin-btn admin-btn-primary" onClick={save} disabled={!loaded || saving}>{saving ? "저장 중…" : "저장"}</button>
        </div>
      </div>
      {msg && <p style={{ margin: 0, padding: "0.5rem 1.5rem", fontSize: "0.8rem", color: "#374151" }}>{msg}</p>}
    </div>
  );
}
