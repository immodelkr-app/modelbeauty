"use client";

import { useEffect, useState } from "react";
import { addMonth, monthKey } from "@/lib/crew-month";

type Row = { crew_id: string; nickname: string; name: string; rrn: string | null; fee: number; withheld: number; income: number; local: number };
type Data = { rows: Row[]; minus: string[]; unpaid: string[] };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const warn: React.CSSProperties = { margin: "0 0 0.75rem", padding: "0.75rem 1rem", borderRadius: 8, background: "#fffbeb", color: "#92400e", fontSize: "0.875rem" };

export default function CrewTax() {
  const [month, setMonth] = useState(() => monthKey(1)); // 지난달에 지급한 것을 이번 달에 신고한다
  const [loaded, setLoaded] = useState<{ month: string; data?: Data; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stale = false;
    fetch(`/api/admin/crew-tax?month=${month}`)
      .then((r) => r.json())
      .then((r) => { if (!stale) setLoaded({ month, data: r.data, error: r.success ? undefined : r.error }); })
      .catch(() => { if (!stale) setLoaded({ month, error: "네트워크 오류가 발생했습니다. 새로고침해주세요." }); });
    return () => { stale = true; };
  }, [month]);

  const data = loaded?.month === month ? loaded.data : undefined;
  const error = loaded?.month === month ? loaded.error : undefined;
  const rows = data?.rows ?? [];
  const sum = (f: (r: Row) => number) => rows.reduce((t, r) => t + f(r), 0);
  const [fee, income, local] = [sum((r) => r.fee), sum((r) => r.income), sum((r) => r.local)];
  const next = addMonth(month, 1);
  const lastDay = new Date(Date.UTC(Number(next.slice(0, 4)), Number(next.slice(5)), 0)).getUTCDate();
  const nextLabel = `${next.slice(0, 4)}년 ${Number(next.slice(5))}월`;
  const label = `${Number(month.slice(5))}월`;
  const noRrn = rows.filter((r) => !r.rrn);

  async function excel() {
    if (!confirm("엑셀에는 크루의 주민등록번호 전체가 들어갑니다.\n신고할 때만 쓰고, 다 쓴 뒤에는 파일을 지워주세요. 받을까요?")) return;
    setBusy(true);
    try {
      const r = await (await fetch("/api/admin/crew-tax", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ month }) })).json();
      if (!r.success) return alert(r.error);
      const XLSX = await import("xlsx");
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((r.data as Data).rows.map((x) => ({
        "지급연월": month, "성명": x.name, "주민등록번호": x.rrn ?? "", "업종코드": "", "지급총액": x.fee, "세율(%)": 3, "소득세": x.income, "지방소득세": x.local, "세금 합계": x.income + x.local, "활동명": x.nickname, "크루에게서 뗀 금액": x.withheld, "실지급액(환불·차감 전)": x.fee - x.withheld,
      }))), "간이지급명세서");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
        { "신고": "원천징수이행상황신고서 (홈택스)", "항목": "사업소득 매월징수(A25)", "인원": rows.length, "총지급액": fee, "세액": income, "기한": `${next}-10` },
        { "신고": "지방소득세 특별징수 (위택스)", "항목": "사업소득", "인원": rows.length, "총지급액": fee, "세액": local, "기한": `${next}-10` },
      ]), "신고 합계");
      XLSX.writeFile(wb, `원천세신고_${month}지급분.xlsx`);
    } catch {
      alert("엑셀을 만들지 못했습니다. 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">{label}에 지급한 크루 원천세</h1>
        <span style={{ display: "flex", gap: "0.5rem" }}>
          <input type="month" className="admin-input" style={{ width: "auto" }} value={month} aria-label="지급한 달" onChange={(e) => { if (e.target.value) setMonth(e.target.value); }} />
          <button className="admin-btn admin-btn-primary" disabled={busy || !rows.length} onClick={excel}>{busy ? "만드는 중..." : "신고용 엑셀 받기"}</button>
        </span>
      </div>
      <p style={{ margin: "0 0 1rem", fontSize: "0.85rem", color: "#4b5563" }}>
        방송한 달이 아니라 <b>크루에게 돈을 보낸 달</b> 기준입니다. &quot;월 정산 마감&quot;에서 지급완료를 누른 금액이 모입니다. (예: 12월 방송을 1월에 지급하면 1월, 신고는 2월)
      </p>

      {error && <p role="alert" style={{ color: "#dc2626" }}>{error}</p>}
      {!data && !error && <p style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>불러오는 중...</p>}
      {!!data?.unpaid.length && <p style={warn}>⚠️ 지급 예정일이 됐는데 지급완료 표시가 없어 빠진 크루: <b>{data.unpaid.join(", ")}</b>. 이미 보내셨다면 &quot;월 정산 마감&quot;에서 지급완료를 눌러주세요. 누른 날이 지급한 날로 기록됩니다.</p>}
      {!!data?.minus.length && <p style={warn}>⚠️ 지난 정산 정정으로 신고 금액이 0원 이하인 크루: <b>{data.minus.join(", ")}</b>. 신고 방법을 세무사에게 확인해주세요.</p>}
      {noRrn.length > 0 && <p style={warn}>⚠️ 주민등록번호가 없거나 잘못된 크루: <b>{noRrn.map((r) => r.nickname).join(", ")}</b>. 크루 관리에서 고쳐주세요.</p>}
      {data && !rows.length && <div className="admin-card" style={{ padding: "2rem", textAlign: "center", color: "#6b7280" }}>{label}에 지급완료로 표시한 크루 정산이 없습니다.</div>}

      {rows.length > 0 && (
        <>
          <div className="admin-card" style={{ marginBottom: "1rem" }}>
            <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>📅 {nextLabel}에 할 일</p>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr style={{ whiteSpace: "nowrap" }}><th>할 일</th><th>기한</th><th>인원</th><th>지급총액</th><th>낼 세금</th></tr></thead>
                <tbody>
                  <tr><td>홈택스 · 원천징수이행상황신고서 (사업소득 매월징수 A25)</td><td>{nextLabel} 10일</td><td>{rows.length}명</td><td>{won(fee)}</td><td style={{ fontWeight: 700 }}>{won(income)}</td></tr>
                  <tr><td>위택스 · 지방소득세 특별징수 (사업소득)</td><td>{nextLabel} 10일</td><td>{rows.length}명</td><td>{won(fee)}</td><td style={{ fontWeight: 700 }}>{won(local)}</td></tr>
                  <tr><td>홈택스 · 간이지급명세서 (거주자의 사업소득)</td><td>{nextLabel} {lastDay}일</td><td>{rows.length}명</td><td>{won(fee)}</td><td>-</td></tr>
                </tbody>
              </table>
            </div>
            <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>기한이 주말·공휴일이면 다음 평일까지입니다. 업종코드는 세무사에게 확인해서 넣어주세요. 크루가 아닌 직원·프리랜서에게 준 돈은 여기에 없습니다.</p>
          </div>

          <div className="admin-card">
            <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>🧾 크루별 신고 내역</p>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr style={{ whiteSpace: "nowrap" }}><th>크루</th><th>이름</th><th>주민등록번호</th><th>지급총액 (세전)</th><th>소득세 3%</th><th>지방소득세 0.3%</th><th>세금 합계</th><th>크루에게서 뗀 금액</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.crew_id} style={{ whiteSpace: "nowrap" }}>
                      <td style={{ fontWeight: 700 }}>{r.nickname}</td><td>{r.name}</td><td>{r.rrn ?? "확인 필요"}</td><td>{won(r.fee)}</td><td>{won(r.income)}</td><td>{won(r.local)}</td><td style={{ fontWeight: 700 }}>{won(r.income + r.local)}</td><td>{won(r.withheld)}</td>
                    </tr>
                  ))}
                  <tr style={{ whiteSpace: "nowrap", fontWeight: 700, background: "#f3f4f6" }}>
                    <td colSpan={3}>합계</td><td>{won(fee)}</td><td>{won(income)}</td><td>{won(local)}</td><td>{won(income + local)}</td><td>{won(sum((r) => r.withheld))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>신고 세금은 한 달 지급총액으로, 크루에게서 뗀 금액은 방송마다 계산해 10원 미만을 버리므로 몇십 원 차이 날 수 있습니다. 지급총액은 환불·차감을 빼기 전 금액입니다.</p>
          </div>
        </>
      )}
    </>
  );
}
