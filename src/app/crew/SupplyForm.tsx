"use client";

import { useState } from "react";

export type Supply = { items: { name: string; qty: number; price: number | null }[]; locked: boolean; vatExtra: boolean };

/** 판매 완료(입금완료)된 상품의 1개 공급가 입력. 업체 지급액 합계는 보여주지 않는다 */
export default function SupplyForm({ id, supply, reload }: { id: string; supply: Supply; reload: () => Promise<void> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { items, locked, vatExtra } = supply;
  if (!items.length || (locked && items.every((i) => i.price == null))) return null;
  const valueOf = (i: Supply["items"][number]) => drafts[i.name] ?? i.price?.toString() ?? "";
  const missing = items.filter((i) => i.price == null).length;

  async function save() {
    setBusy(true);
    try {
      const d = await (await fetch(`/api/crew/broadcasts/${id}/supply`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prices: items.map((i) => ({ name: i.name, price: valueOf(i) === "" ? null : Number(valueOf(i)) })) }) })).json();
      if (!d.success) return alert(d.error);
      await reload();
      setDrafts({});
      alert("공급가를 저장했습니다. 관리자가 확인하면 반영됩니다.");
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 저장됐는지 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details style={{ margin: "0 0 0.75rem", padding: "0.75rem 0.9rem", border: "1px solid #e5e7eb", borderRadius: 12, fontSize: "0.92rem", color: "#111827" }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>
        공급가 입력 <span style={{ fontSize: "0.82rem", color: locked ? "#15803d" : missing ? "#b45309" : "#1d4ed8" }}>{locked ? "확인 완료" : missing ? `${missing}개 미입력` : "관리자 확인 대기"}</span>
      </summary>
      {items.map((i) => (
        <label key={i.name} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 8 }}>
          <span style={{ overflowWrap: "anywhere" }}>{i.name} <span style={{ color: "#6b7280" }}>× {i.qty}</span></span>
          {locked ? <b style={{ flexShrink: 0 }}>{i.price == null ? "-" : `${i.price.toLocaleString("ko-KR")}원`}</b> : (
            <input
              value={valueOf(i) && Number(valueOf(i)).toLocaleString("ko-KR")}
              onChange={(e) => setDrafts({ ...drafts, [i.name]: e.target.value.replace(/\D/g, "").slice(0, 9) })}
              inputMode="numeric" placeholder="1개 공급가" aria-label={`${i.name} 1개 공급가`} disabled={busy}
              style={{ width: 130, flexShrink: 0, padding: "0.6rem", fontSize: "1rem", textAlign: "right", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#111827" }}
            />
          )}
        </label>
      ))}
      {!locked && (
        <>
          <p style={{ margin: "0.6rem 0", fontSize: "0.78rem", color: "#6b7280" }}>입금완료된 상품만 나옵니다. 업체가 알려준 <b>1개 가격</b>을 넣어주세요{vatExtra ? " (부가세를 뺀 금액)" : ""}. 내 정산금은 판매가 기준이라 바뀌지 않습니다.</p>
          <button onClick={save} disabled={busy || items.some((i) => valueOf(i) === "")} style={{ width: "100%", padding: "0.75rem", border: 0, borderRadius: 10, background: "#111827", color: "#fff", fontWeight: 700, fontSize: "0.95rem", cursor: "pointer", opacity: busy || items.some((i) => valueOf(i) === "") ? 0.4 : 1 }}>{busy ? "저장 중..." : "공급가 저장"}</button>
        </>
      )}
    </details>
  );
}
