"use client";

import { useState } from "react";
import { CREW_RATES_KEY, parseRates, type CrewRates as Rates } from "@/lib/live-order-sheet";

const FIELDS: [Exclude<keyof Rates, "startDate">, string][] = [
  ["soloCash", "단독 · 계좌이체 (%)"],
  ["soloCard", "단독 · 카드 (%)"],
  ["jointCash", "공동 1인당 · 계좌이체 (%)"],
  ["jointCard", "공동 1인당 · 카드 (%)"],
  ["cardFee", "카드 수수료율 (%)"],
];

/** 계산서 미발급 업체 방송의 크루 수수료율 기본값 설정 */
export default function CrewRates({ rates, onSaved }: { rates: Rates; onSaved: (r: Rates) => void }) {
  const [form, setForm] = useState<Record<keyof Rates, string>>(() => Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, String(v)])) as Record<keyof Rates, string>);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const value = parseRates(form);
    if (!value) return alert("적용 시작일과 0~100 사이의 비율을 모두 입력해주세요.");
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: CREW_RATES_KEY, value }) });
      const result = await res.json();
      if (!result.success) return alert(result.error ?? "저장에 실패했습니다.");
      onSaved(value);
      alert("저장했습니다. 이미 비율이 저장된 방송은 바뀌지 않습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <details className="admin-card" style={{ marginBottom: "1rem", padding: "0.75rem 1rem" }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>⚙️ 크루 수수료율 설정 (계산서 미발급·부가세 포함 업체)</summary>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", margin: "0.75rem 0" }}>
        {FIELDS.map(([k, label]) => (
          <div key={k} className="admin-field">
            <label className="admin-label" htmlFor={`rate-${k}`}>{label}</label>
            <input id={`rate-${k}`} className="admin-input" type="number" min={0} max={100} step="0.01" value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} />
          </div>
        ))}
        <div className="admin-field">
          <label className="admin-label" htmlFor="rate-start">카드 비율 적용 시작 방송일</label>
          <input id="rate-start" className="admin-input" type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} />
        </div>
      </div>
      <button onClick={save} disabled={saving} className="admin-btn admin-btn-primary admin-btn-sm">{saving ? "저장 중…" : "설정 저장"}</button>
      <p className="admin-input-hint" style={{ marginTop: "0.5rem" }}>택배비를 뺀 판매가 기준, 원천세 3.3% 공제 전 비율입니다. 방송 등록·수정 창에 기본값으로 들어가고, 저장된 방송은 그때의 비율을 유지합니다. 업체 관리에 카드 비율을 따로 넣은 업체는 그 비율을 씁니다.</p>
    </details>
  );
}
