"use client";

import { useEffect, useState } from "react";
import { addMonth, monthKey } from "@/lib/crew-month";
import { saveFiles } from "@/lib/save-folder";
import { salesReport, type ReportData, type Row } from "@/lib/sales-report";

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const hours = (m: number) => (m ? `${Number((m / 60).toFixed(1))}시간` : "-");
const perShow = (r: Row) => (r.count ? Math.round(r.sales / r.count) : 0);

export default function SalesReport() {
  const [data, setData] = useState<ReportData | null>(null);
  const [error, setError] = useState("");
  const [from, setFrom] = useState(() => monthKey(1));
  const [to, setTo] = useState(() => monthKey());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/admin/external-activities").then((r) => r.json())
      .then((r) => (r.success ? setData(r.data) : setError(r.error)))
      .catch(() => setError("네트워크 오류가 발생했습니다. 새로고침해주세요."));
  }, []);

  if (error) return <p role="alert" style={{ color: "#dc2626" }}>{error}</p>;
  if (!data) return <p style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>불러오는 중...</p>;

  const first = data.activities.map((a) => a.scheduled_at.slice(0, 7)).sort()[0] ?? monthKey();
  const ranges: [string, string, string][] = [["이번 달", monthKey(), monthKey()], ["지난달", monthKey(1), monthKey(1)], ["최근 3개월", addMonth(monthKey(), -2), monthKey()], ["올해", `${monthKey().slice(0, 4)}-01`, monthKey()], ["전체", first, monthKey()]];
  const r = salesReport(data, from, to);
  const title = from === to ? from : `${from}~${to}`;
  const share = (x: Row) => (r.total.sales ? `${Math.round((x.sales / r.total.sales) * 100)}%` : "-");
  const most = (rows: Row[], f: (x: Row) => number) => { const max = Math.max(0, ...rows.map(f)); return max ? rows.filter((x) => f(x) === max).map((x) => x.name).join(", ") : "-"; };
  const crewNames = [...new Set(r.pairs.map((p) => p.crew))];

  const excel = async () => {
    setBusy(true);
    try {
      const done = await saveFiles(async () => {
        const XLSX = await import("xlsx");
        const line = (head: string) => (x: Row) => ({ [head]: x.name, "방송 횟수": x.count, "방송 시간(분)": x.minutes, "매출": x.sales, "방송당 매출": perShow(x), "입금 주문수": x.sold, "조회수": x.views, "크루 정산금(세전)": x.pay, "아임모델 수익": x.house, "수익 미계산 방송": x.pending });
        const wb = XLSX.utils.book_new();
        const sheet = (name: string, rows: object[]) => { const ws = XLSX.utils.json_to_sheet(rows); ws["!cols"] = [{ wch: 20 }, ...Array(10).fill({ wch: 15 })]; XLSX.utils.book_append_sheet(wb, ws, name); };
        sheet("업체별", [...r.vendors, r.total].map(line("업체")));
        sheet("크루별", r.crews.map(line("크루")));
        sheet("크루×업체", r.pairs.map((p) => ({ "크루": p.crew, ...line("업체")(p) })));
        sheet("월별", r.months.map(line("월")));
        return [{ name: `아임모델_매출보고서_${title}.xlsx`, data: XLSX.write(wb, { type: "array", bookType: "xlsx" }) }];
      });
      if (done) alert(done);
    } catch (e) {
      alert((e as Error).message || "저장하지 못했습니다. 다시 시도해주세요.");
    } finally {
      setBusy(false);
    }
  };

  const table = (head: string, rows: Row[], total?: Row) => (
    <div className="admin-card" style={{ marginBottom: "1.25rem" }}>
      <h2 style={{ margin: 0, padding: "0.9rem 1rem", fontSize: "1rem" }}>{head}별</h2>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr style={{ whiteSpace: "nowrap" }}><th>{head}</th><th>방송</th><th>시간</th><th>매출</th><th>비중</th><th>방송당 매출</th><th>입금 주문</th><th>조회수</th><th>크루 정산금</th><th>아임모델 수익</th></tr></thead>
          <tbody>
            {[...rows, ...(total ? [total] : [])].map((x) => (
              <tr key={x.name} style={{ whiteSpace: "nowrap", ...(x === total ? { fontWeight: 700, background: "#f9fafb" } : {}) }}>
                <td>{x.name}</td><td>{x.count}회</td><td>{hours(x.minutes)}</td><td><b>{won(x.sales)}</b></td><td>{head === "크루" || x !== total ? share(x) : "100%"}</td><td>{won(perShow(x))}</td><td>{x.sold}건</td><td>{x.views.toLocaleString("ko-KR")}</td><td>{won(x.pay)}</td>
                <td style={{ color: x.house < 0 ? "#dc2626" : undefined }}>{won(x.house)}{x.pending > 0 && <span style={{ color: "#b45309" }}> (미계산 {x.pending}건)</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <>
      <div className="admin-section-header">
        <h1 className="admin-section-title">매출 보고서</h1>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", alignItems: "center" }}>
          <input type="month" className="admin-input" style={{ width: "auto" }} value={from} max={to} aria-label="시작 월" onChange={(e) => { if (e.target.value) { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); } }} />
          ~
          <input type="month" className="admin-input" style={{ width: "auto" }} value={to} min={from} aria-label="끝 월" onChange={(e) => { if (e.target.value) { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value); } }} />
          <button className="admin-btn admin-btn-primary admin-btn-sm" disabled={busy || !r.total.count} onClick={excel}>{busy ? "저장 중..." : "📥 보고서 엑셀 저장"}</button>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem", marginBottom: "1rem" }}>
        {ranges.map(([label, f, t]) => <button key={label} aria-pressed={from === f && to === t} className={`admin-btn admin-btn-sm ${from === f && to === t ? "admin-btn-primary" : "admin-btn-secondary"}`} onClick={() => { setFrom(f); setTo(t); }}>{label}</button>)}
      </div>

      {!r.total.count ? <div className="admin-card" style={{ padding: "2rem", textAlign: "center", color: "#6b7280" }}>이 기간에 진행한 방송이 없습니다</div> : (
        <>
          <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "0.75rem", margin: "0 0 1.25rem" }}>
            {[["총매출", won(r.total.sales)], ["방송", `${r.total.count}회 · ${hours(r.total.minutes)}`], ["방송당 매출", won(perShow(r.total))], ["아임모델 수익", won(r.total.house)], ["매출 1위 업체", most(r.vendors, (x) => x.sales)], ["방송 최다 업체", most(r.vendors, (x) => x.count)], ["매출 1위 크루", most(r.crews, (x) => x.sales)], ["방송 최다 크루", most(r.crews, (x) => x.count)]].map(([k, v]) => (
              <div key={k} className="admin-card" style={{ padding: "0.9rem 1rem" }}><dt style={{ fontSize: "0.8rem", color: "#6b7280" }}>{k}</dt><dd style={{ margin: "0.25rem 0 0", fontSize: "1.1rem", fontWeight: 700 }}>{v}</dd></div>
            ))}
          </dl>
          {r.unmatched > 0 && <p role="alert" style={{ color: "#b45309" }}>방송과 연결되지 않은 입금 주문 {r.unmatched}건은 빠져 있습니다. 크루 방송 관리에서 방송 날짜와 크루를 확인해주세요.</p>}
          {table("업체", r.vendors, r.total)}
          {table("크루", r.crews)}
          <div className="admin-card" style={{ marginBottom: "1.25rem" }}>
            <h2 style={{ margin: 0, padding: "0.9rem 1rem", fontSize: "1rem" }}>어느 크루가 어느 업체 방송을 했나</h2>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr style={{ whiteSpace: "nowrap" }}><th>크루</th>{r.vendors.map((v) => <th key={v.name}>{v.name}</th>)}</tr></thead>
                <tbody>
                  {crewNames.map((crew) => {
                    const mine = r.pairs.filter((p) => p.crew === crew);
                    const max = Math.max(...mine.map((p) => p.count));
                    return (
                      <tr key={crew} style={{ whiteSpace: "nowrap" }}>
                        <td><b>{crew}</b></td>
                        {r.vendors.map((v) => { const p = mine.find((x) => x.vendor === v.name); return <td key={v.name} style={p?.count === max ? { background: "#fdf2f8" } : undefined}>{p ? <><b>{p.count}회</b> · {won(p.sales)}</> : "-"}</td>; })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {r.months.length > 1 && table("월", r.months)}
          <p style={{ fontSize: "0.8rem", color: "#6b7280" }}>
            매출은 입금완료 주문의 판매가(택배비 제외)와 채널 매출을 더한 금액입니다. 공동 방송의 금액은 출연 크루가 똑같이 나누고 방송 횟수는 각자 1회로 셉니다. 분홍 칸은 그 크루가 가장 많이 방송한 업체입니다.
            아임모델 수익에는 환불·차감 기록과 쇼핑몰 일반 주문이 들어 있지 않습니다. 이 보고서는 내부용이니 크루나 업체에 보내지 마세요.
          </p>
        </>
      )}
    </>
  );
}
