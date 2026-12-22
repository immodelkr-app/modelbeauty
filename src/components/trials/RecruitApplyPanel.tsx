"use client";
// ============================================================
// RecruitApplyPanel — 구성형 모집(오디션 등) 지원 버튼 + 신청서 모달
// · 신청서 항목은 어드민이 구성한 form_fields대로 그린다.
// · 이미 지원했으면 모집 마감 전까지 같은 화면에서 수정한다.
// · 사진은 휴대폰에서 긴 변 1600px JPEG로 줄인 뒤 비공개 저장소로 바로 올린다.
// · 영상은 용량 문제로 직접 올리지 않고 링크 또는 메일로 받는다.
// ============================================================

import { useState } from "react";
import { useAuthStore } from "@/store/auth.store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { RecruitField, SnsValue, VideoValue } from "@/lib/recruit-form";

interface Props {
  campaignId: string;
  campaignTitle: string;
  kindLabel: string;
  isClosed: boolean;
  initialApplied: boolean;
  fields: RecruitField[];
  feeAmount: number;
  feeAccount: string;
  videoEmail: string;
}

type Answers = Record<string, unknown>;
type Refund = { bank: string; account: string; holder: string };

const MAX_EDGE = 1600;
const MAX_UPLOAD = 10 * 1024 * 1024;

/** 큰 사진을 긴 변 1600px JPEG로 줄인다. 디코딩 실패(HEIC 등)나 더 커지면 원본을 돌려준다. */
async function compressImage(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (blob && blob.size < file.size) return blob;
  } catch {
    // 디코딩 불가 → 원본 업로드 시도
  }
  return file;
}

export default function RecruitApplyPanel({
  campaignId, campaignTitle, kindLabel, isClosed, initialApplied, fields, feeAmount, feeAccount, videoEmail,
}: Props) {
  const { isLoggedIn, masterUser } = useAuthStore();
  const [applied, setApplied] = useState(initialApplied);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<"created" | "updated" | null>(null);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [answers, setAnswers] = useState<Answers>({});
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState<Record<string, boolean>>({});
  const [refund, setRefund] = useState<Refund>({ bank: "", account: "", holder: "" });

  const setA = (key: string, value: unknown) => setAnswers((prev) => ({ ...prev, [key]: value }));
  const hasFee = feeAmount > 0;

  const handleOpen = async () => {
    if (!isLoggedIn) {
      alert("로그인 후 지원할 수 있어요. 아임모델 라이브에 가입하고 로그인해주세요.");
      return;
    }
    setOpen(true);
    setLoading(true);
    try {
      const res = await fetch(`/api/trials/${campaignId}/apply`);
      const result = await res.json();
      if (result.success && result.data) {
        const d = result.data;
        setName(d.applicantName ?? "");
        setPhone(d.applicantPhone ?? "");
        setAnswers(d.answers ?? {});
        const p: Record<string, string> = {};
        for (const f of fields) {
          const path = d.answers?.[f.key];
          if (f.type === "image" && typeof path === "string" && d.imageUrls?.[path]) p[f.key] = d.imageUrls[path];
        }
        setPreviews(p);
        if (d.refund) setRefund({ bank: d.refund.bank ?? "", account: d.refund.account ?? "", holder: d.refund.holder ?? "" });
        setApplied(true);
      } else {
        setName(masterUser?.name || "");
        setPhone(masterUser?.phoneNumber || "");
        setAnswers({});
        setPreviews({});
        setRefund({ bank: "", account: "", holder: masterUser?.name || "" });
        // 마이페이지 SNS 정보로 SNS 항목 미리 채우기
        const sns = fields.find((f) => f.type === "sns");
        if (sns) {
          fetch("/api/mypage/profile")
            .then((r) => r.json())
            .then((r) => {
              if (!r.success) return;
              const pre: SnsValue = {};
              if (r.data.snsInstagram && sns.options?.includes("인스타그램")) pre["인스타그램"] = { id: r.data.snsInstagram, followers: null };
              if (r.data.snsYoutube && sns.options?.includes("유튜브")) pre["유튜브"] = { id: r.data.snsYoutube, followers: null };
              if (Object.keys(pre).length) setAnswers((prev) => (prev[sns.key] ? prev : { ...prev, [sns.key]: pre }));
            })
            .catch(() => {});
        }
      }
    } catch {
      alert("신청서를 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
      setOpen(false);
    } finally {
      setLoading(false);
    }
  };

  const handleImage = async (field: RecruitField, file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      alert("사진 파일만 올릴 수 있어요.");
      return;
    }
    setUploading((u) => ({ ...u, [field.key]: true }));
    try {
      const blob = await compressImage(file);
      const contentType = blob === file ? file.type : "image/jpeg";
      if (blob.size > MAX_UPLOAD) {
        alert("사진 용량이 너무 커요(10MB 초과). 다른 사진을 골라주세요.");
        return;
      }
      const res = await fetch("/api/trials/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentType, size: blob.size }),
      });
      const result = await res.json();
      if (!result.success) {
        alert(result.error ?? "업로드에 실패했어요. 다른 사진을 골라주세요.");
        return;
      }
      const { error } = await createSupabaseBrowserClient()
        .storage.from("applications")
        .uploadToSignedUrl(result.data.path, result.data.token, blob, { contentType });
      if (error) {
        alert("업로드에 실패했어요. 인터넷 연결을 확인하고 다시 시도해주세요.");
        return;
      }
      setA(field.key, result.data.path);
      setPreviews((p) => ({ ...p, [field.key]: URL.createObjectURL(blob) }));
    } catch {
      alert("업로드 중 오류가 발생했어요. 다시 시도해주세요.");
    } finally {
      setUploading((u) => ({ ...u, [field.key]: false }));
    }
  };

  const handleSubmit = async () => {
    if (!name.trim() || !phone.trim()) {
      alert("이름과 연락처를 입력해주세요.");
      return;
    }
    if (Object.values(uploading).some(Boolean)) {
      alert("사진을 올리는 중이에요. 잠시만 기다려주세요.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/trials/${campaignId}/apply`, {
        method: applied ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ applicantName: name.trim(), applicantPhone: phone.trim(), answers, refund: hasFee ? refund : undefined }),
      });
      const result = await res.json();
      if (result.success) {
        setDone(applied ? "updated" : "created");
        setApplied(true);
        setOpen(false);
      } else {
        alert(result.error ?? "제출에 실패했어요.");
      }
    } catch {
      alert("네트워크 오류가 발생했어요.");
    } finally {
      setSubmitting(false);
    }
  };

  const mailtoHref = videoEmail
    ? `mailto:${videoEmail}?subject=${encodeURIComponent(`[${campaignTitle} 영상] ${name || "이름"} / ${phone || "연락처"}`)}`
    : "";
  const copyEmail = () => {
    navigator.clipboard?.writeText(videoEmail).then(
      () => alert("메일 주소를 복사했어요."),
      () => alert(videoEmail)
    );
  };

  // ── 스타일 ────────────────────────────────────────────
  const inputStyle: React.CSSProperties = {
    width: "100%", border: "1px solid var(--mb-gray-200)", borderRadius: "10px",
    padding: "0.65rem 0.75rem", fontSize: "0.875rem", fontFamily: "inherit", boxSizing: "border-box",
  };
  const labelStyle: React.CSSProperties = { fontSize: "0.8125rem", fontWeight: 700, marginBottom: "0.4rem" };
  const helpStyle: React.CSSProperties = { margin: "0 0 0.45rem", fontSize: "0.75rem", color: "var(--mb-gray-500)", lineHeight: 1.5 };
  const chip = (on: boolean): React.CSSProperties => ({
    padding: "0.45rem 0.8rem", borderRadius: "999px", fontSize: "0.8125rem", fontWeight: 700, cursor: "pointer",
    border: "1px solid", borderColor: on ? "var(--mb-pink-600)" : "var(--mb-gray-200)",
    background: on ? "var(--mb-pink-50)" : "#fff", color: on ? "var(--mb-pink-600)" : "var(--mb-gray-600)",
  });
  const req = (f: RecruitField) =>
    f.required ? null : <span style={{ fontWeight: 400, color: "var(--mb-gray-500)" }}> (선택)</span>;

  const renderField = (f: RecruitField) => {
    const v = answers[f.key];
    const label = (
      <>
        <div style={labelStyle}>{f.label}{req(f)}</div>
        {f.help && <p style={helpStyle}>{f.help}</p>}
      </>
    );

    switch (f.type) {
      case "text":
        return <>{label}<input value={(v as string) ?? ""} onChange={(e) => setA(f.key, e.target.value)} style={inputStyle} /></>;
      case "textarea":
        return <>{label}<textarea value={(v as string) ?? ""} onChange={(e) => setA(f.key, e.target.value)} rows={3} style={{ ...inputStyle, resize: "vertical" }} /></>;
      case "number":
        return <>{label}<input type="number" inputMode="numeric" min={0} value={(v as number | string) ?? ""} onChange={(e) => setA(f.key, e.target.value)} style={{ ...inputStyle, maxWidth: 200 }} /></>;
      case "select":
        return (
          <>{label}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              {f.options?.map((o) => (
                <button key={o} type="button" onClick={() => setA(f.key, o)} style={chip(v === o)} aria-pressed={v === o}>{o}</button>
              ))}
            </div>
          </>
        );
      case "checkboxes": {
        const arr = Array.isArray(v) ? (v as string[]) : [];
        return (
          <>{label}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
              {f.options?.map((o) => {
                const on = arr.includes(o);
                return (
                  <button key={o} type="button" aria-pressed={on} style={chip(on)}
                    onClick={() => setA(f.key, on ? arr.filter((x) => x !== o) : [...arr, o])}>
                    {o}
                  </button>
                );
              })}
            </div>
          </>
        );
      }
      case "sns": {
        const sns = (v as SnsValue) ?? {};
        const setSns = (next: SnsValue) => setA(f.key, next);
        return (
          <>{label}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", marginBottom: "0.5rem" }}>
              {f.options?.map((p) => {
                const on = !!sns[p];
                return (
                  <button key={p} type="button" aria-pressed={on} style={chip(on)}
                    onClick={() => {
                      const next = { ...sns };
                      if (on) delete next[p];
                      else next[p] = { id: "", followers: null };
                      setSns(next);
                    }}>
                    {on ? "✓ " : ""}{p}
                  </button>
                );
              })}
            </div>
            {f.options?.filter((p) => sns[p]).map((p) => (
              <div key={p} style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: "0.4rem", marginBottom: "0.4rem" }}>
                <input
                  aria-label={`${p} 아이디 또는 링크`}
                  value={sns[p].id}
                  onChange={(e) => setSns({ ...sns, [p]: { ...sns[p], id: e.target.value } })}
                  placeholder={`${p} 아이디 또는 링크`}
                  style={inputStyle}
                />
                <input
                  aria-label={`${p} 팔로워 수`}
                  type="number" inputMode="numeric" min={0}
                  value={sns[p].followers ?? ""}
                  onChange={(e) => setSns({ ...sns, [p]: { ...sns[p], followers: e.target.value === "" ? null : Number(e.target.value) } })}
                  placeholder="팔로워 수"
                  style={inputStyle}
                />
              </div>
            ))}
          </>
        );
      }
      case "image": {
        const preview = previews[f.key];
        const busy = uploading[f.key];
        return (
          <>{label}
            <label
              style={{
                display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem",
                width: 140, height: 180, borderRadius: "12px", overflow: "hidden", cursor: busy ? "default" : "pointer",
                border: "1px dashed var(--mb-gray-300, #d1d5db)", background: "var(--mb-gray-50)", position: "relative",
              }}
            >
              {preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={preview} alt={`${f.label} 미리보기`} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <span style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", textAlign: "center", whiteSpace: "pre-line" }}>
                  {busy ? "올리는 중..." : "📷\n사진 선택"}
                </span>
              )}
              {preview && (
                <span style={{ position: "absolute", bottom: 6, left: 6, right: 6, textAlign: "center", fontSize: "0.72rem", fontWeight: 700, background: "rgba(0,0,0,0.6)", color: "#fff", borderRadius: 8, padding: "3px 0" }}>
                  {busy ? "올리는 중..." : "다시 선택"}
                </span>
              )}
              <input
                type="file" accept="image/*" disabled={busy}
                onChange={(e) => { handleImage(f, e.target.files?.[0]); e.target.value = ""; }}
                style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
                aria-label={`${f.label} 첨부`}
              />
            </label>
          </>
        );
      }
      case "video": {
        const vid = (v as VideoValue) ?? null;
        return (
          <>{label}
            <p style={helpStyle}>영상은 용량이 커서 이 화면에서 바로 올릴 수 없어요. 아래 두 방법 중 편한 걸로 보내주세요.</p>
            <div style={{ display: "flex", gap: "0.4rem", marginBottom: "0.6rem" }}>
              <button type="button" aria-pressed={vid?.method === "link"} style={chip(vid?.method === "link")}
                onClick={() => setA(f.key, { method: "link", link: vid?.link ?? "" })}>① 링크 넣기</button>
              {videoEmail && (
                <button type="button" aria-pressed={vid?.method === "email"} style={chip(vid?.method === "email")}
                  onClick={() => setA(f.key, { method: "email" })}>② 메일로 보내기</button>
              )}
            </div>
            {vid?.method === "link" && (
              <>
                <input
                  value={vid.link ?? ""} onChange={(e) => setA(f.key, { method: "link", link: e.target.value })}
                  placeholder="https://youtu.be/... 또는 https://drive.google.com/..." style={inputStyle} aria-label="영상 링크"
                />
                <p style={{ ...helpStyle, marginTop: "0.4rem" }}>
                  유튜브는 &lsquo;일부 공개&rsquo;로 올려주세요. 구글 드라이브는 공유 설정을 &lsquo;링크가 있는 모든 사용자&rsquo;로 바꿔야 저희가 볼 수 있어요.
                </p>
              </>
            )}
            {vid?.method === "email" && (
              <div style={{ padding: "0.75rem", background: "var(--mb-gray-50)", borderRadius: "10px", fontSize: "0.8125rem", lineHeight: 1.6 }}>
                <div>받는 주소: <b>{videoEmail}</b></div>
                <div style={{ color: "var(--mb-gray-500)" }}>메일 제목에 이름과 연락처를 꼭 적어주세요.</div>
                <div style={{ display: "flex", gap: "0.4rem", marginTop: "0.5rem" }}>
                  <a href={mailtoHref} style={{ ...chip(true), textDecoration: "none" }}>✉️ 메일 보내기</a>
                  <button type="button" onClick={copyEmail} style={chip(false)}>주소 복사</button>
                </div>
              </div>
            )}
          </>
        );
      }
      case "consent":
        return (
          <label style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", cursor: "pointer", padding: "0.75rem", background: "var(--mb-gray-50)", borderRadius: "10px" }}>
            <input
              type="checkbox" checked={v === true} onChange={(e) => setA(f.key, e.target.checked)}
              style={{ width: 17, height: 17, marginTop: 1, flexShrink: 0, accentColor: "var(--mb-pink-600)" }}
            />
            <span style={{ fontSize: "0.78125rem", color: "var(--mb-gray-600)", lineHeight: 1.5 }}>
              {f.required && <span style={{ color: "var(--mb-pink-600)", fontWeight: 700, marginRight: 4 }}>[필수]</span>}
              {f.label}
            </span>
          </label>
        );
    }
  };

  const buttonText = applied
    ? isClosed ? "✅ 지원 완료" : "✅ 지원 완료 · 신청서 수정하기"
    : isClosed ? "모집 마감" : `${kindLabel} 지원하기`;
  const buttonDisabled = isClosed;

  return (
    <>
      <button
        onClick={handleOpen}
        disabled={buttonDisabled}
        style={{
          width: "100%", padding: "0.9rem", border: "none", borderRadius: "12px", fontSize: "1rem", fontWeight: 800,
          cursor: buttonDisabled ? "default" : "pointer",
          background: buttonDisabled ? "var(--mb-gray-100)" : applied ? "#191919" : "var(--mb-pink-600)",
          color: buttonDisabled ? "var(--mb-gray-500)" : "#fff",
        }}
      >
        {buttonText}
      </button>
      {applied && !isClosed && (
        <p style={{ margin: "0.5rem 0 0", fontSize: "0.75rem", color: "var(--mb-gray-500)", textAlign: "center" }}>
          모집 마감 전까지 신청서를 수정할 수 있어요.
        </p>
      )}

      {open && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem", zIndex: 1000 }}
        >
          <div
            role="dialog" aria-modal="true" aria-label={`${kindLabel} 신청서`}
            style={{ background: "#fff", borderRadius: "16px", padding: "1.5rem", width: "100%", maxWidth: 480, maxHeight: "90vh", overflowY: "auto" }}
          >
            <h3 style={{ margin: "0 0 0.4rem", fontSize: "1.1rem", fontWeight: 800 }}>
              {applied ? "신청서 수정" : `${kindLabel} 신청서`}
            </h3>
            <p style={{ margin: "0 0 1.25rem", fontSize: "0.8125rem", color: "var(--mb-gray-500)" }}>{campaignTitle}</p>

            {loading ? (
              <div style={{ padding: "2rem", textAlign: "center", color: "var(--mb-gray-500)" }}>불러오는 중...</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
                  <div>
                    <div style={labelStyle}>이름</div>
                    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="홍길동" style={inputStyle} />
                  </div>
                  <div>
                    <div style={labelStyle}>연락처</div>
                    <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="010-0000-0000" inputMode="tel" style={inputStyle} />
                  </div>
                </div>

                {fields.filter((f) => f.type !== "consent").map((f) => <div key={f.key}>{renderField(f)}</div>)}

                {hasFee && (
                  <div style={{ padding: "1rem", border: "1px solid var(--mb-gray-200)", borderRadius: "12px" }}>
                    <div style={labelStyle}>참가비 {feeAmount.toLocaleString()}원 · 환불 계좌</div>
                    <p style={helpStyle}>
                      참가비는 아래 계좌로 입금해주세요. 1차 서류에서 탈락하면 지원자 본인 계좌로 전액 돌려드려요.
                    </p>
                    <div style={{ padding: "0.6rem 0.75rem", background: "var(--mb-gray-50)", borderRadius: "10px", fontSize: "0.8125rem", marginBottom: "0.75rem" }}>
                      입금 계좌: <b>{feeAccount}</b>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.4rem", marginBottom: "0.4rem" }}>
                      <input value={refund.bank} onChange={(e) => setRefund({ ...refund, bank: e.target.value })} placeholder="은행 (예: 국민)" aria-label="환불 은행" style={inputStyle} />
                      <input value={refund.holder} onChange={(e) => setRefund({ ...refund, holder: e.target.value })} placeholder="예금주" aria-label="예금주" style={inputStyle} />
                    </div>
                    <input value={refund.account} onChange={(e) => setRefund({ ...refund, account: e.target.value })} placeholder="환불받을 계좌번호" inputMode="numeric" aria-label="환불 계좌번호" style={inputStyle} />
                  </div>
                )}

                {fields.filter((f) => f.type === "consent").map((f) => <div key={f.key}>{renderField(f)}</div>)}

                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.25rem" }}>
                  <button
                    onClick={() => setOpen(false)}
                    style={{ flex: 1, padding: "0.75rem", border: "1px solid var(--mb-gray-200)", background: "#fff", borderRadius: "10px", fontSize: "0.875rem", fontWeight: 700, cursor: "pointer" }}
                  >
                    닫기
                  </button>
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    style={{ flex: 2, padding: "0.75rem", border: "none", background: "var(--mb-pink-600)", color: "#fff", borderRadius: "10px", fontSize: "0.875rem", fontWeight: 700, cursor: submitting ? "default" : "pointer", opacity: submitting ? 0.6 : 1 }}
                  >
                    {submitting ? "제출 중..." : applied ? "수정 완료" : "지원하기"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {done && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: "1rem", zIndex: 1000 }}>
          <div role="dialog" aria-modal="true" style={{ background: "#fff", borderRadius: "16px", padding: "1.5rem", width: "100%", maxWidth: 420 }}>
            <h3 style={{ margin: "0 0 0.75rem", fontSize: "1.1rem", fontWeight: 800 }}>
              {done === "created" ? "🎉 지원이 접수되었어요" : "✅ 신청서를 수정했어요"}
            </h3>
            <div style={{ fontSize: "0.875rem", lineHeight: 1.7, color: "var(--mb-gray-700, #374151)" }}>
              {hasFee && done === "created" && (
                <p style={{ margin: "0 0 0.75rem" }}>
                  참가비 <b>{feeAmount.toLocaleString()}원</b>을 아래 계좌로 입금해주세요. 입금자명은 지원자 이름으로 해주세요.
                  <br />
                  <b>{feeAccount}</b>
                </p>
              )}
              {videoEmail && (answers[fields.find((f) => f.type === "video")?.key ?? ""] as VideoValue | undefined)?.method === "email" && (
                <p style={{ margin: "0 0 0.75rem" }}>
                  1분 자기소개 영상을 <b>{videoEmail}</b>(으)로 보내주세요. 메일 제목에 이름과 연락처를 적어주세요.
                </p>
              )}
              <p style={{ margin: 0 }}>결과는 아임모델 라이브 앱에서 발표해요. 모집 마감 전까지 신청서를 수정할 수 있어요.</p>
            </div>
            <button
              onClick={() => setDone(null)}
              style={{ width: "100%", marginTop: "1.25rem", padding: "0.75rem", border: "none", background: "var(--mb-pink-600)", color: "#fff", borderRadius: "10px", fontSize: "0.875rem", fontWeight: 700, cursor: "pointer" }}
            >
              확인
            </button>
          </div>
        </div>
      )}
    </>
  );
}
