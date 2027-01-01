"use client";

import { useState } from "react";
import CrewAdjustments from "@/components/admin/CrewAdjustments";
import CrewClosings from "@/components/admin/CrewClosings";
import CrewTax from "@/components/admin/CrewTax";
import SalesReport from "@/components/admin/SalesReport";
import CrewBroadcasts from "@/components/admin/CrewBroadcasts";

const TABS = { sales: "📈 방송 매출", report: "📊 매출 보고서", adjustments: "↩️ 환불·차감 기록", closing: "✅ 월 정산 마감", tax: "🧾 원천세 신고" } as const;

export default function AdminCrewSalesPage() {
  const [tab, setTab] = useState<keyof typeof TABS>("sales");
  return (
    <>
      <div role="group" aria-label="화면 선택" style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem" }}>
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`admin-btn admin-btn-sm ${tab === k ? "admin-btn-primary" : "admin-btn-secondary"}`}>{TABS[k]}</button>
        ))}
      </div>
      {tab === "sales" ? <CrewBroadcasts view="sales" /> : tab === "report" ? <SalesReport /> : tab === "adjustments" ? <CrewAdjustments /> : tab === "closing" ? <CrewClosings /> : <CrewTax />}
    </>
  );
}
