"use client";

import { useCallback, useEffect, useState } from "react";
import { crewMonth, defaultPayDate, hasSettlement, monthKey, type Adjustment, type Closing } from "@/lib/crew-month";
import { statementName, statementRows, type StatementInput } from "@/lib/crew-statement";
import { canPickFolder, pickFolder, saveFiles } from "@/lib/save-folder";

type Crew = { id: string; name: string; deleted: boolean; broadcasts: StatementInput[]; adjustments: Adjustment[]; closings: Closing[] };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const red = (n: number) => (n < 0 ? "#dc2626" : "#111827");

export default function CrewClosings() {
  const [crews, setCrews] = useState<Crew[] | null>(null);
  const [error, setError] = useState("");
  // 보름까지는 지난달 마감 기간, 그 뒤는 이번 달 미리보기
  const [month, setMonth] = useState(() => monthKey(new Date().getDate() <= 15 ? 1 : 0));
  const [payDate, setPayDate] = useState(() => defaultPayDate(month));
  const [checked, setChecked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await (await fetch("/api/admin/crew-adjustments")).json();
      if (result.success) { setCrews(result.data.crews); setChecked([]); setError(""); }
      else setError(result.error);
    } catch {
      setError("네트워크 오류가 발생했습니다. 새로고침해주세요.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const send = async (method: "POST" | "PATCH", body: object) => {
    setBusy(true);
    try {
      const result = await (await fetch("/api/admin/crew-closings", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!result.success) alert(result.error);
      await load();
      return result;
    } catch {
      alert("네트워크 오류가 발생했습니다. 새로고침해서 처리됐는지 확인해주세요.");
      return { success: false };
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p role="alert" style={{ color: "#dc2626" }}>{error}</p>;
  if (!crews) return <p style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>불러오는 중...</p>;

  const rows = crews.map((c) => ({ c, m: crewMonth(c.broadcasts, month, c.adjustments, c.closings) })).filter(({ c, m }) => !c.deleted || c.closings.length || hasSettlement(m));
  const closed = rows.some((r) => r.m.closing);
  const ended = month < monthKey();
  const targets = rows.filter((r) => hasSettlement(r.m) || r.m.pending > 0);
  const pending = rows.reduce((t, r) => t + r.m.pending, 0);
  const allChecked = targets.every((r) => checked.includes(r.c.id));
  const total = rows.reduce((t, r) => t + Math.max(0, r.m.net), 0);
  const label = `${Number(month.slice(5))}월`;

  const close = async () => {
    if (!confirm(`${label} 정산을 마감할까요?\n지급액 합계 ${won(total)} · 지급 예정일 ${payDate}${pending ? `\n\n⚠️ 수수료율이 없는 방송 ${pending}건은 이번에 빠지고, 입력하면 다음 달 정산에 들어갑니다.` : ""}\n\n마감하면 금액을 바꿀 수 없고 크루에게 바로 알림이 갑니다.`)) return;
    const result = await send("POST", { yearMonth: month, payDate, expected: Object.fromEntries(rows.map((r) => [r.c.id, r.m.net])) });
    if (result.success) alert(`${label} 정산을 마감했습니다.${result.data.missed.length ? `\n앱 알림을 받지 못한 크루: ${result.data.missed.join(", ")}\n아래 "알림 보내기"에서 카카오톡이나 문자로 보내주세요.` : "\n크루에게 알림을 보냈습니다."}`);
  };

  // 크루별 정산 내역서: 정해둔 폴더 안의 크루 이름 폴더에 한 장씩 저장
  const saveStatements = async () => {
    setBusy(true);
    try {
      const done = await saveFiles(async () => {
        const XLSX = await import("xlsx");
        return targets.map(({ c, m }) => {
          const ws = XLSX.utils.aoa_to_sheet(statementRows(c.name, m, payDate));
          for (const cell of Object.values(ws)) if (cell?.t === "n") cell.z = "#,##0";
          ws["!cols"] = [26, 24, 16, 44, 14, 14, 13, 14].map((wch) => ({ wch }));
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, `${label} 정산`);
          return { folder: c.name, name: statementName(c.name, month), data: XLSX.write(wb, { type: "array", bookType: "xlsx" }) };
        });
      });
      if (done) alert(done);
    } catch (e) {
      alert((e as Error).message || "저장하지 못했습니다. 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">{label} 정산 {closed ? "마감됨" : "마감 전"}</h1>
        <input type="month" className="admin-input" style={{ width: "auto" }} value={month} aria-label="정산 월" onChange={(e) => { if (!e.target.value) return; setMonth(e.target.value); setPayDate(defaultPayDate(e.target.value)); setChecked([]); }} />
      </div>
      <p style={{ margin: "0 0 1rem", fontSize: "0.85rem", color: "#4b5563" }}>
        크루별 내역을 보고 확인에 체크한 뒤 마감하세요. 마감한 뒤 들어온 반품이나 늦게 입력한 공급가는 다음 달 정산에 자동으로 반영됩니다. 앱 결제 주문은 &quot;앱 결제 정산&quot; 탭에서 따로 정산합니다.
      </p>

      {targets.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center", marginBottom: "1rem" }}>
          <button className="admin-btn admin-btn-primary" disabled={busy} onClick={saveStatements}>📥 {label} 크루별 내역서 저장</button>
          {canPickFolder() && <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={busy} onClick={() => pickFolder(true).then((d) => d && alert(`이제 "${d.name}" 폴더에 저장합니다.`), () => alert("폴더를 바꾸지 못했습니다."))}>저장 폴더 바꾸기</button>}
          <span style={{ fontSize: "0.8rem", color: "#6b7280" }}>{canPickFolder() ? "처음 한 번만 \"크루정산\" 폴더를 고르면 크루 이름 폴더에 나눠 저장됩니다." : "이 브라우저에서는 다운로드 폴더에 저장됩니다. PC 크롬이나 엣지를 쓰면 폴더를 정할 수 있습니다."}</span>
        </div>
      )}
      {targets.length === 0 && <div className="admin-card" style={{ padding: "2rem", textAlign: "center", color: "#6b7280" }}>이 달에 정산할 내용이 없습니다</div>}
      {targets.map(({ c, m }) => (
        <div key={c.id} className="admin-card" style={{ marginBottom: "1rem" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem 1rem", alignItems: "center", justifyContent: "space-between", padding: "0.75rem 1rem" }}>
            <b>{c.name}</b>
            {m.closing ? (
              <span style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
                <span>{m.net > 0 ? (m.closing.paid_at ? `지급완료 ${new Date(m.closing.paid_at).toLocaleDateString("ko-KR")}` : `${m.closing.pay_date} 지급 예정`) : "지급 없음"}</span>
                {m.net > 0 && (
                  <button className={`admin-btn admin-btn-sm ${m.closing.paid_at ? "admin-btn-secondary" : "admin-btn-primary"}`} disabled={busy} onClick={() => confirm(m.closing!.paid_at ? `${c.name} 지급완료 표시를 취소할까요?` : `${c.name}에게 ${won(m.net)}을 보내셨나요?\n지급완료로 표시합니다. (송금은 직접 하셔야 합니다)`) && send("PATCH", { id: m.closing!.id, action: m.closing!.paid_at ? "unpaid" : "paid" })}>
                    {m.closing.paid_at ? "지급완료 취소" : "지급완료"}
                  </button>
                )}
                <select className="admin-select" style={{ width: "auto" }} value="" disabled={busy} aria-label={`${c.name} 정산 알림 보내기`} onChange={async (e) => { const via = e.target.value; if (confirm(`${c.name}에게 정산 내역을 보낼까요?`) && (await send("PATCH", { id: m.closing!.id, action: "notify", via })).success) alert("보냈습니다."); }}>
                  <option value="">알림 보내기 ▾</option>
                  <option value="push">앱 알림</option>
                  <option value="kakao">카카오톡</option>
                  <option value="sms">문자</option>
                </select>
              </span>
            ) : (
              <label style={{ display: "flex", gap: "0.4rem", alignItems: "center", cursor: "pointer", fontWeight: 700 }}>
                <input type="checkbox" checked={checked.includes(c.id)} onChange={(e) => setChecked((l) => (e.target.checked ? [...l, c.id] : l.filter((x) => x !== c.id)))} /> 내역 확인함
              </label>
            )}
          </div>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr style={{ whiteSpace: "nowrap" }}><th>날짜</th><th>내용</th><th>세전</th><th>원천세 3.3%</th><th>금액</th></tr></thead>
              <tbody>
                {m.carry !== 0 && <tr><td>-</td><td>지난달 이월</td><td>-</td><td>-</td><td style={{ color: red(m.carry) }}>{won(m.carry)}</td></tr>}
                {m.lines.map((l) => (
                  <tr key={l.activity_id}>
                    <td style={{ whiteSpace: "nowrap" }}>{l.date}</td>
                    <td>{l.label}{l.late && <b style={{ color: "#b45309" }}> · 지난 정산 정정 ({l.note})</b>}</td>
                    <td>{won(l.amount)}</td>
                    <td>{l.tax ? won(-l.tax) : "-"}</td>
                    <td style={{ color: red(l.amount - l.tax) }}>{won(l.amount - l.tax)}</td>
                  </tr>
                ))}
                {m.entries.map((e) => (
                  <tr key={e.id}><td style={{ whiteSpace: "nowrap" }}>{e.entry_date}</td><td>환불·차감 · {e.reason}</td><td>-</td><td>-</td><td style={{ color: red(e.amount) }}>{won(e.amount)}</td></tr>
                ))}
                <tr style={{ fontWeight: 700, background: "#f9fafb" }}>
                  <td colSpan={4}>{m.net < 0 ? "지급 없음 · 다음 달로 이월" : "지급액"}{m.pending > 0 && <span style={{ color: "#b45309" }}> (수수료율 미입력 {m.pending}건 제외)</span>}</td>
                  <td style={{ color: red(m.net) }}>{won(m.net)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ))}

      {!closed && targets.length > 0 && (
        <div className="admin-card" style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "end", padding: "1rem" }}>
          <div className="admin-field">
            <label className="admin-label" htmlFor="pay-date">지급 예정일 (공휴일이면 바꿔주세요)</label>
            <input id="pay-date" type="date" className="admin-input" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </div>
          <b>지급액 합계 {won(total)}</b>
          <button className="admin-btn admin-btn-primary" disabled={busy || !ended || !allChecked || !payDate} onClick={close}>{busy ? "처리 중..." : `${label} 정산 마감`}</button>
          {!ended ? <span style={{ color: "#b45309" }}>{label}이 끝난 뒤에 마감할 수 있습니다. 지금은 미리보기입니다.</span> : !allChecked && <span style={{ color: "#b45309" }}>모든 크루의 내역을 확인에 체크해주세요.</span>}
        </div>
      )}
    </>
  );
}
