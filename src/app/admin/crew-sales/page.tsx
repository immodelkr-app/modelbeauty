"use client";

import { useState } from "react";
import CrewBroadcasts from "@/components/admin/CrewBroadcasts";
import SalesReport from "@/components/admin/SalesReport";

const TABS = { sales: "📈 방송 매출", report: "📊 매출 보고서" } as const;

export default function AdminCrewSalesPage() {
  const [tab, setTab] = useState<keyof typeof TABS>("sales");
  return (
    <>
      <div role="group" aria-label="화면 선택" style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem" }}>
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`admin-btn admin-btn-sm ${tab === k ? "admin-btn-primary" : "admin-btn-secondary"}`}>{TABS[k]}</button>
        ))}
      </div>
      {tab === "sales" ? <CrewBroadcasts view="sales" /> : <SalesReport />}
    </>
  );
}
