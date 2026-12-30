"use client";

import { useCallback, useEffect, useState } from "react";
import { SHIP_ENTRY, crewMonth, monthKey, type Adjustment, type Closing, type MonthInput } from "@/lib/crew-month";

type Entry = Adjustment & { crew_id: string | null; vendor_id: string | null; canceled_at: string | null };
type Option = { id: string; name: string; active: boolean };
type Data = { entries: Entry[]; crews: { id: string; name: string; broadcasts: MonthInput[]; adjustments: Adjustment[]; closings: Closing[] }[]; crewOptions: Option[]; vendorOptions: Option[] };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const red = (n: number) => (n < 0 ? "#dc2626" : "#111827");
const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD
const emptyForm = () => ({ target: "", deposit_crew: "", sign: "-", entry_date: today(), amount: "", sold_on: "", product: "", reason: "" });

export default function CrewAdjustments() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await (await fetch("/api/admin/crew-adjustments")).json();
      if (result.success) { setData(result.data); setError(""); }
      else setError(result.error);
    } catch {
      setError("네트워크 오류가 발생했습니다. 새로고침해주세요.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const send = async (method: "POST" | "PATCH", body: object) => {
    setSaving(true);
    try {
      const result = await (await fetch("/api/admin/crew-adjustments", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
      if (!result.success) { alert(result.error); return false; }
      await load();
      return true;
    } catch {
      alert("네트워크 오류가 발생했습니다. 새로고침해서 저장됐는지 확인해주세요.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const isVendor = form.target.startsWith("vendor:");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const [type, id] = form.target.split(":");
    // 판매일·상품은 사유 앞에 붙여 저장한다 → 정산서, 크루 화면, 알림 어디서나 같은 내용이 보인다
    const sold = [form.sold_on && `${Number(form.sold_on.slice(5, 7))}/${Number(form.sold_on.slice(8))} 판매`, form.product.trim()].filter(Boolean).join(" · ");
    const reason = sold ? `[${sold}] ${form.reason.trim()}` : form.reason;
    const amount = Number(form.amount.replace(/[,\s원]/g, "")) * (form.sign === "-" ? -1 : 1);
    if (await send("POST", { ...(isVendor ? { vendor_id: id, crew_id: form.deposit_crew } : { [`${type}_id`]: id }), entry_date: form.entry_date, amount, reason })) setForm(emptyForm());
  };

  if (error) return <p role="alert" style={{ color: "#dc2626" }}>{error}</p>;
  if (!data) return <p style={{ padding: "3rem", textAlign: "center", color: "#6b7280" }}>불러오는 중...</p>;

  const crewName = (id: string | null) => data.crewOptions.find((c) => c.id === id)?.name ?? "크루 미지정";
  const nameOf = (e: Entry) => (e.vendor_id ? `${data.vendorOptions.find((v) => v.id === e.vendor_id)?.name ?? "(삭제된 업체)"} 디파짓${e.crew_id ? ` · ${crewName(e.crew_id)} 몫` : ""}` : crewName(e.crew_id));
  const balances = data.crews.filter((c) => c.adjustments.length > 0);
  const deposits = data.vendorOptions
    .map((v) => ({ ...v, list: data.entries.filter((e) => e.vendor_id === v.id && !e.canceled_at) }))
    .filter((v) => v.list.length > 0);
  const set = (k: keyof ReturnType<typeof emptyForm>) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <div className="admin-section-header"><h1 className="admin-section-title">환불·차감 기록</h1></div>

      <form onSubmit={submit} className="admin-card" style={{ marginBottom: "1rem", padding: "1rem", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "0.75rem", alignItems: "end" }}>
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-target">크루 / 업체</label>
          <select id="adj-target" className="admin-select" required value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value, sign: e.target.value.startsWith("vendor:") ? "+" : "-" }))}>
            <option value="">선택</option>
            <optgroup label="크루">{data.crewOptions.filter((c) => c.active).map((c) => <option key={c.id} value={`crew:${c.id}`}>{c.name}</option>)}</optgroup>
            <optgroup label="업체">{data.vendorOptions.filter((v) => v.active).map((v) => <option key={v.id} value={`vendor:${v.id}`}>{v.name}</option>)}</optgroup>
          </select>
        </div>
        {isVendor && (
          <div className="admin-field">
            <label className="admin-label" htmlFor="adj-crew">어느 크루 방송 몫</label>
            <select id="adj-crew" className="admin-select" value={form.deposit_crew} onChange={set("deposit_crew")}>
              <option value="">지정 안 함</option>
              {data.crewOptions.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-sign">구분</label>
          <select id="adj-sign" className="admin-select" value={form.sign} onChange={set("sign")}>
            <option value="-">{isVendor ? "디파짓 사용 (-)" : "정산에서 차감 (-)"}</option>
            <option value="+">{isVendor ? "디파짓 적립 (+)" : "정산에 추가 (+)"}</option>
          </select>
        </div>
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-date">날짜 (이 달 정산에 반영)</label>
          <input id="adj-date" type="date" className="admin-input" required value={form.entry_date} onChange={set("entry_date")} />
        </div>
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-amount">금액 (원)</label>
          <input id="adj-amount" className="admin-input" inputMode="numeric" required value={form.amount} onChange={set("amount")} placeholder="예: 50000" />
        </div>
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-sold">판매한 방송 날짜 (반품일 때)</label>
          <input id="adj-sold" type="date" className="admin-input" value={form.sold_on} onChange={set("sold_on")} />
        </div>
        <div className="admin-field">
          <label className="admin-label" htmlFor="adj-product">판매 상품 (반품일 때)</label>
          <input id="adj-product" className="admin-input" maxLength={100} value={form.product} onChange={set("product")} placeholder="예: 3번 코트 블랙 66" />
        </div>
        <div className="admin-field" style={{ gridColumn: "1 / -1" }}>
          <label className="admin-label" htmlFor="adj-reason">사유</label>
          <input id="adj-reason" className="admin-input" required maxLength={150} value={form.reason} onChange={set("reason")} placeholder="예: 반품 (공급가 + 왕복 택배비)" />
          <p className="admin-input-hint">크루 기록은 저장하면 바로 그 크루의 내 정산금에 반영되고 사유도 그대로 보입니다. 고객 이름·연락처는 적지 마세요. 라이브 주문서에서 무료배송으로 체크한 택배비 4,000원은 자동으로 빠지니 여기에 또 적지 마세요 (반품이면 돌아오는 택배비만 적기).</p>
        </div>
        <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>{saving ? "저장 중..." : "기록 추가"}</button>
      </form>

      {balances.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0, padding: "0.75rem 1rem", fontWeight: 700 }}>크루 정산 잔액</p>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr style={{ whiteSpace: "nowrap" }}><th>크루</th><th>월</th><th>지난달 이월</th><th>방송 정산금</th><th>환불·차감</th><th>남은 정산금</th></tr></thead>
              <tbody>
                {balances.flatMap((c) => [0, 1].map((ago) => {
                  const m = crewMonth(c.broadcasts, monthKey(ago), c.adjustments, c.closings);
                  return (
                    <tr key={`${c.id}${ago}`} style={{ whiteSpace: "nowrap" }}>
                      <td style={{ fontWeight: 700 }}>{c.name}</td>
                      <td>{m.label}</td>
                      <td style={{ color: red(m.carry) }}>{won(m.carry)}</td>
                      <td>{won(m.fee - m.tax)}{m.pending > 0 && <span style={{ color: "#b45309" }}> · 수수료율 미입력 {m.pending}건</span>}</td>
                      <td style={{ color: red(m.adjust) }}>{won(m.adjust)}</td>
                      <td style={{ fontWeight: 700, color: red(m.net) }}>{won(m.net)}</td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
          <p style={{ margin: 0, padding: "0.5rem 1rem 0.75rem", fontSize: "0.75rem", color: "#6b7280" }}>
            마이너스로 끝난 달은 다음 달로 넘어가고, 플러스로 끝난 달은 그 달 몫으로 지급합니다. 마감한 달의 날짜로는 기록할 수 없으니 이번 달 날짜로 적어주세요. 방송 정산금 중 이미 보낸 돈이 있는 달에 마이너스가 되면, 보낸 금액도 &quot;정산에서 차감&quot;으로 적어야 잔액이 맞습니다. 앱 방송 주문의 정산은 &quot;크루 정산&quot; 메뉴에 따로 있습니다.
          </p>
        </div>
      )}

      {deposits.length > 0 && (
        <div className="admin-card" style={{ marginBottom: "1rem", padding: "0.75rem 1rem" }}>
          <p style={{ margin: "0 0 0.4rem", fontWeight: 700 }}>업체 디파짓 잔액</p>
          {deposits.flatMap((v) => [...new Set(v.list.map((e) => e.crew_id))].map((crew) => {
            const sum = v.list.filter((e) => e.crew_id === crew).reduce((t, e) => t + e.amount, 0);
            return <div key={`${v.id}${crew}`}>{v.name} · {crewName(crew)} <b style={{ color: red(sum) }}>{won(sum)}</b></div>;
          }))}
          <p style={{ margin: "0.4rem 0 0", fontSize: "0.75rem", color: "#6b7280" }}>크루 정산금은 바꾸지 않습니다. 다음 방송에서 쓸 때는 방송 수정에서 업체공급가를 원래 금액으로 넣고 &quot;예치금 사용&quot;을 체크하면 여기 잔액에서 자동으로 빠집니다. 같은 사용을 여기에 또 적으면 두 번 빠지니 주의해주세요. 크루를 지정한 디파짓은 그 크루의 크루 홈에 업체명과 잔액만 보입니다(사유는 안 보임).</p>
        </div>
      )}

      <div className="admin-card">
        <div className="admin-table-wrap">
          {data.entries.length === 0 ? (
            <p style={{ padding: "2rem", margin: 0, textAlign: "center", color: "#6b7280" }}>아직 기록이 없습니다</p>
          ) : (
            <table className="admin-table">
              <thead><tr style={{ whiteSpace: "nowrap" }}><th>날짜</th><th>크루 / 업체</th><th>금액</th><th>사유</th><th>관리</th></tr></thead>
              <tbody>
                {data.entries.map((e) => (
                  <tr key={`${e.id}${e.crew_id}${e.entry_date}`} style={e.canceled_at ? { opacity: 0.6, textDecoration: "line-through" } : undefined}>
                    <td style={{ whiteSpace: "nowrap" }}>{e.entry_date}</td>
                    <td style={{ whiteSpace: "nowrap", fontWeight: 700 }}>{nameOf(e)}</td>
                    <td style={{ whiteSpace: "nowrap", fontWeight: 700, color: red(e.amount) }}>{won(e.amount)}</td>
                    <td>{e.reason}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {e.id.startsWith(SHIP_ENTRY) ? <span style={{ fontSize: "0.75rem", color: "#6b7280" }}>자동 · 라이브 주문서에서 변경</span> : e.id.startsWith("use:") ? <span style={{ fontSize: "0.75rem", color: "#6b7280" }}>방송 수정에서 변경</span> : e.canceled_at ? "취소됨" : (
                        <button className="admin-btn admin-btn-secondary admin-btn-sm" disabled={saving} onClick={() => confirm(`${nameOf(e)} ${won(e.amount)} 기록을 취소할까요?\n기록은 남고 정산 계산에서만 빠집니다.`) && send("PATCH", { id: e.id })}>기록 취소</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
