"use client";

import { useState } from "react";
import AppSettlements from "@/components/admin/AppSettlements";
import CrewAdjustments from "@/components/admin/CrewAdjustments";
import CrewClosings from "@/components/admin/CrewClosings";
import CrewTax from "@/components/admin/CrewTax";

const TABS = { closing: "✅ 월 정산 마감", adjustments: "↩️ 환불·차감 기록", tax: "🧾 원천세 신고", app: "🛍️ 앱 결제 정산" } as const;

export default function AdminSettlementsPage() {
  const [tab, setTab] = useState<keyof typeof TABS>("closing");
  return (
    <>
      <div role="group" aria-label="화면 선택" style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem" }}>
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`admin-btn admin-btn-sm ${tab === k ? "admin-btn-primary" : "admin-btn-secondary"}`}>{TABS[k]}</button>
        ))}
      </div>
      {tab === "closing" ? <CrewClosings /> : tab === "adjustments" ? <CrewAdjustments /> : tab === "tax" ? <CrewTax /> : <AppSettlements />}
    </>
  );
}
