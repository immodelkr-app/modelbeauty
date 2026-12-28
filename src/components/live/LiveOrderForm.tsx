"use client";

// 라이브 주문서 입력칸. 고객 화면(/live-order/[crews])과 관리자의 문자 주문 대신 입력이 함께 쓴다

import { useState } from "react";
import Link from "next/link";
import PostcodeModal from "./PostcodeModal";

const input: React.CSSProperties = { width: "100%", padding: "0.85rem 1rem", fontSize: "1rem", border: "1px solid #ccc", borderRadius: 10, boxSizing: "border-box", background: "#fff", color: "#111" };
const label: React.CSSProperties = { display: "block", fontWeight: 600, margin: "1rem 0 0.4rem" };
const button: React.CSSProperties = { width: "100%", marginTop: "1.25rem", padding: "1rem", fontSize: "1.05rem", fontWeight: 700, color: "#fff", background: "var(--mb-gradient)", border: 0, borderRadius: 12, cursor: "pointer" };

const EMPTY = { productName: "", optionText: "", quantity: "1", name: "", depositorName: "", phone: "", address: "", addressDetail: "", wantsCard: false, consent: false, website: "" };

export default function LiveOrderForm({ activityId, notice = "", manual = false, crewName, onSaved }: {
  activityId: string;
  notice?: string;
  /** 관리자가 문자 주문을 대신 입력 */
  manual?: boolean;
  /** 통합 주문서: 고른 크루를 주문 버튼에서 한 번 더 확인 */
  crewName?: string;
  onSaved?: () => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [searching, setSearching] = useState(false);
  const [apartment, setApartment] = useState(false); // 아파트는 동·호수 필수
  const [typing, setTyping] = useState(false); // 주소 검색이 안 열리면 직접 입력
  const search = () => { if (!typing) setSearching(true); };
  const field = (k: "productName" | "optionText" | "quantity" | "name" | "depositorName" | "phone" | "address" | "addressDetail") => ({
    id: `lo-${k}`,
    style: input,
    value: form[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value }),
  });

  const fullAddress = `${form.address} ${form.addressDetail}`.trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.address.trim()) return setError("주소 검색을 눌러 배송받을 주소를 선택해주세요.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch(manual ? "/api/admin/live-orders" : "/api/live-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, address: fullAddress, quantity: Number(form.quantity), activityId }),
      });
      const d = await res.json();
      if (!d.success) return setError(d.error);
      if (manual) {
        setForm(EMPTY);
        onSaved?.();
      } else {
        setDone(true);
        window.scrollTo(0, 0);
      }
    } catch {
      setError("인터넷 연결을 확인하고 다시 눌러주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div role="status" style={{ textAlign: "center" }}>
        <div style={{ fontSize: "3rem" }} aria-hidden="true">✅</div>
        <h2 style={{ fontSize: "1.3rem", margin: "0.5rem 0" }}>주문이 접수되었습니다</h2>
        <p>{form.productName} {form.optionText} · {form.quantity}개</p>
        <div style={{ background: "#f5f3ff", borderRadius: 12, padding: "1rem", margin: "1rem 0", textAlign: "left", whiteSpace: "pre-line" }}>
          {form.wantsCard
            ? "금액 확인 후 카드 결제 링크를 문자로 보내드립니다. 10만원 미만이면 입금 계좌를 안내해 드려요."
            : notice || "입금 계좌는 방송에서 안내해 드립니다."}
        </div>
        <button type="button" style={button} onClick={() => { setForm({ ...form, productName: "", optionText: "", quantity: "1" }); setDone(false); }}>
          다른 상품도 주문하기
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <label style={label} htmlFor="lo-productName">제품번호 또는 상품명 *</label>
      <input {...field("productName")} required maxLength={200} placeholder="예: 12번" />
      <label style={label} htmlFor="lo-optionText">옵션 (색상·사이즈)</label>
      <input {...field("optionText")} maxLength={200} placeholder="예: 블랙 / L" />
      <label style={label} htmlFor="lo-quantity">수량 *</label>
      <input {...field("quantity")} type="number" required min={1} max={999} inputMode="numeric" />
      <label style={label} htmlFor="lo-name">이름 *</label>
      <input {...field("name")} required maxLength={50} autoComplete={manual ? "off" : "name"} />
      <label style={label} htmlFor="lo-depositorName">입금자명 (이름과 다를 때만)</label>
      <input {...field("depositorName")} maxLength={50} />
      <label style={label} htmlFor="lo-phone">휴대폰 번호 *</label>
      <input {...field("phone")} type="tel" required maxLength={20} placeholder="01012345678" autoComplete={manual ? "off" : "tel"} />
      <label style={label} htmlFor="lo-address">배송받을 주소 *</label>
      {manual ? (
        <input {...field("address")} required maxLength={300} placeholder="도로명 주소와 동·호수" autoComplete="off" />
      ) : (
        <>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input {...field("address")} readOnly={!typing} onClick={search} maxLength={200} placeholder={typing ? "도로명 주소와 건물 이름" : "주소를 검색해주세요"} style={{ ...input, flex: 1, minWidth: 0 }} />
            {!typing && <button type="button" onClick={search} style={{ ...button, width: "auto", margin: 0, padding: "0 1rem", fontSize: "1rem", whiteSpace: "nowrap" }}>주소 검색</button>}
          </div>
          {typing && <p role="status" style={{ fontSize: "0.9rem", color: "#555", margin: "0.4rem 0 0" }}>주소 검색을 열 수 없습니다. 도로명 주소를 직접 적어주세요.</p>}
          <label style={label} htmlFor="lo-addressDetail">상세주소 (동·호수){apartment && " *"}</label>
          <input {...field("addressDetail")} required={apartment} maxLength={90} placeholder="예: 101동 1001호" autoComplete="address-line2" />
          {form.address && (
            <p style={{ margin: "0.6rem 0 0", padding: "0.75rem 1rem", borderRadius: 10, background: "var(--mb-pink-50)", color: "#111", lineHeight: 1.5, wordBreak: "keep-all", overflowWrap: "anywhere" }}>
              <b style={{ display: "block", fontSize: "0.85rem", color: "var(--mb-pink-700)" }}>이 주소로 보내드려요</b>
              {fullAddress}
            </p>
          )}
          {searching && (
            <PostcodeModal
              onClose={() => setSearching(false)}
              onFail={() => { setSearching(false); setTyping(true); }}
              onSelect={(address, isApartment) => {
                setForm((f) => ({ ...f, address }));
                setApartment(isApartment);
                setError("");
                setSearching(false);
              }}
            />
          )}
        </>
      )}

      <fieldset style={{ border: 0, padding: 0, margin: "1.25rem 0 0" }}>
        <legend style={label}>결제방법 *</legend>
        {[[false, "현금 입금"], [true, "카드 희망"]].map(([v, text]) => (
          <label key={String(v)} style={{ marginRight: "1.5rem", fontSize: "1rem" }}>
            <input type="radio" name="wantsCard" checked={form.wantsCard === v} onChange={() => setForm({ ...form, wantsCard: v as boolean })} /> {text as string}
          </label>
        ))}
        <p style={{ fontSize: "0.85rem", color: "#555", margin: "0.5rem 0 0" }}>카드결제는 10만원 이상부터 가능하며, 금액 확인 후 결제 링크를 문자로 보내드립니다.</p>
      </fieldset>

      {!manual && (
        <>
          <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} style={{ position: "absolute", left: -9999, width: 1, height: 1 }} />
          <label style={{ display: "block", margin: "1.25rem 0 0", fontSize: "0.9rem", lineHeight: 1.5 }}>
            <input type="checkbox" required checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />{" "}
            <b>개인정보 수집·이용에 동의합니다 (필수)</b><br />
            <span style={{ color: "#555" }}>
              항목: 이름, 입금자명, 휴대폰 번호, 주소, 주문 내용 · 목적: 주문 확인, 결제 안내, 배송 · 보관: 관련 법령에 따라 5년.
              배송을 위해 해당 방송을 진행한 크루에게 이름, 휴대폰 번호, 주소, 주문 내용이 제공되며 발송 30일 뒤에는 볼 수 없습니다.
              동의하지 않으면 주문할 수 없습니다. <Link href="/privacy" target="_blank" style={{ textDecoration: "underline" }}>개인정보처리방침</Link>
            </span>
          </label>
        </>
      )}

      {error && <p role="alert" style={{ color: "#dc2626", margin: "1rem 0 0" }}>{error}</p>}
      <button type="submit" disabled={busy || !activityId} style={{ ...button, opacity: busy || !activityId ? 0.6 : 1 }}>{busy ? "저장 중..." : manual ? "주문 추가" : crewName ? `${crewName} 방송에 주문하기` : "주문하기"}</button>
    </form>
  );
}
