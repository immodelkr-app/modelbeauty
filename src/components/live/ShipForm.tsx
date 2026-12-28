"use client";

// 택배사 + 송장번호 입력 (관리자 라이브 주문서, 크루 배송 관리 공용)

import { useState } from "react";
import { CARRIER_CODES } from "@/lib/sweettracker";

const DEFAULT_CARRIER = "06"; // 라이브 주문은 로젠택배로 보낸다

const box: React.CSSProperties = { height: 48, padding: "0 0.75rem", fontSize: "1rem", boxSizing: "border-box", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#111", minWidth: 0 };

export default function ShipForm({ carrierCode, trackingNo, busy, onShip }: {
  carrierCode?: string | null;
  trackingNo?: string | null;
  busy: boolean;
  onShip: (carrierCode: string, trackingNo: string) => void;
}) {
  const [carrier, setCarrier] = useState(carrierCode ?? DEFAULT_CARRIER);
  const [no, setNo] = useState(trackingNo ?? "");
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); onShip(carrier, no); }}
      style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "0.75rem" }}
    >
      <select aria-label="택배사" style={{ ...box, flex: "1 1 110px" }} value={carrier} onChange={(e) => setCarrier(e.target.value)}>
        {Object.entries(CARRIER_CODES).sort().map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
      <input aria-label="송장번호" style={{ ...box, flex: "2 1 160px" }} value={no} onChange={(e) => setNo(e.target.value)} required maxLength={40} inputMode="numeric" placeholder="송장번호" />
      <button type="submit" disabled={busy} style={{ flex: "1 1 100px", height: 48, padding: "0 1rem", border: 0, borderRadius: 10, background: "var(--mb-gradient)", color: "#fff", fontWeight: 700, fontSize: "1rem", cursor: "pointer", opacity: busy ? 0.6 : 1 }}>
        {trackingNo ? "송장 수정" : "발송완료"}
      </button>
    </form>
  );
}
