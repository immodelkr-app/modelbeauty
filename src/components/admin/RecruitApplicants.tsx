"use client";
// ============================================================
// RecruitApplicants — 구성형 모집(오디션 등) 지원자 관리 모달
// 상태 변경은 지원자에게 바로 보이지 않고, [결과 발표]를 눌러야 공개 + 앱 푸시된다.
// ============================================================

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  formatAnswer,
  isBelowAuditionQualification,
  type RecruitField,
  type RecruitSettings,
  type VideoValue,
} from "@/lib/recruit-form";

export interface RecruitCampaign {
  id: string;
  title: string;
  form_fields: RecruitField[];
  stages: string[] | null;
  settings: RecruitSettings | null;
  results_published_at: string | null;
}

interface Applicant {
  id: string;
  applicant_name: string | null;
  applicant_phone: string | null;
  answers: Record<string, unknown> | null;
  image_urls: Record<string, string | null>;
  refund_bank: string | null;
  refund_holder: string | null;
  refund_account_masked: string | null;
  deposit_confirmed_at: string | null;
  refunded_at: string | null;
  video_received_at: string | null;
  status: string;
  published_status: string | null;
  applied_at: string;
  updated_at: string | null;
}

interface Props {
  campaign: RecruitCampaign;
  onClose: () => void;
  onChanged: () => void;
}

export default function RecruitApplicants({ campaign, onClose, onChanged }: Props) {
  const stages = campaign.stages ?? [];
  const fields = campaign.form_fields;
  const hasFee = (campaign.settings?.feeAmount ?? 0) > 0;
  const imageFields = fields.filter((f) => f.type === "image");
  const videoField = fields.find((f) => f.type === "video");
  const infoFields = fields.filter((f) => !["image", "video", "consent"].includes(f.type));

  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("전체");
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [showPublish, setShowPublish] = useState(false);
  const [pubTitle, setPubTitle] = useState(campaign.settings?.announcementTitle ?? "");
  const [pubBody, setPubBody] = useState(campaign.settings?.announcementBody ?? "");
  const [pubPush, setPubPush] = useState(true);
  const [publishing, setPublishing] = useState(false);

  // 처리 후 새로고침: 목록을 그대로 둔 채 조용히 갱신한다.
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/trials/${campaign.id}/applicants`);
      const result = await res.json();
      if (result.success) setApplicants(result.data ?? []);
      else alert(result.error ?? "지원자 목록을 불러올 수 없습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, [campaign.id]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/trials/${campaign.id}/applicants`)
      .then((r) => r.json())
      .then((result) => {
        if (!alive) return;
        if (result.success) setApplicants(result.data ?? []);
        else alert(result.error ?? "지원자 목록을 불러올 수 없습니다.");
      })
      .catch(() => alive && alert("네트워크 오류가 발생했습니다."))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [campaign.id]);

  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of applicants) m[a.status] = (m[a.status] ?? 0) + 1;
    return m;
  }, [applicants]);
  const unpublished = applicants.filter((a) => a.status !== a.published_status).length;
  const shown = filter === "전체" ? applicants : applicants.filter((a) => a.status === filter);

  const patch = async (a: Applicant, body: Record<string, unknown>, optimistic: Partial<Applicant>) => {
    setApplicants((list) => list.map((x) => (x.id === a.id ? { ...x, ...optimistic } : x)));
    try {
      const res = await fetch(`/api/admin/trials/${campaign.id}/applicants/${a.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!result.success) {
        alert(result.error ?? "처리에 실패했습니다.");
        load();
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
      load();
    }
  };
  const now = () => new Date().toISOString();

  const reveal = async (a: Applicant) => {
    const res = await fetch(`/api/admin/trials/${campaign.id}/applicants/${a.id}`);
    const result = await res.json();
    if (result.success) setRevealed((r) => ({ ...r, [a.id]: result.data.account }));
    else alert(result.error ?? "계좌를 불러올 수 없습니다.");
  };

  const publish = async () => {
    if (!pubTitle.trim()) { alert("발표 공지 제목을 입력해주세요."); return; }
    if (!confirm(
      `지원자 ${applicants.length}명의 현재 상태를 결과로 공개합니다.` +
      (pubPush ? "\n지원자 전원에게 앱 푸시도 발송됩니다." : "") +
      "\n진행할까요?"
    )) return;
    setPublishing(true);
    try {
      const res = await fetch(`/api/admin/trials/${campaign.id}/publish-results`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ announcementTitle: pubTitle, announcementBody: pubBody, sendPush: pubPush }),
      });
      const result = await res.json();
      if (result.success) {
        const p = result.push;
        alert(
          `✅ 결과 발표 완료 (지원자 ${result.applicantCount}명)` +
          (pubPush ? `\n📱 앱푸시: 대상 기기 ${p.targetCount}대 · 성공 ${p.successCount} · 실패 ${p.failureCount}${p.error ? `\n⚠️ ${p.error}` : ""}` : "")
        );
        setShowPublish(false);
        load();
        onChanged();
      } else {
        alert(result.error ?? "발표에 실패했습니다.");
      }
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setPublishing(false);
    }
  };

  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
  const chk: React.CSSProperties = { display: "flex", alignItems: "center", gap: 4, fontSize: "0.75rem", whiteSpace: "nowrap", cursor: "pointer" };

  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div className="admin-modal-container" style={{ maxWidth: 1400, width: "100%" }} onClick={(e) => e.stopPropagation()}>
        <div className="admin-modal-header">
          <h2 className="admin-modal-title">{campaign.title} — 지원자 {applicants.length}명</h2>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <button onClick={() => setShowPublish((v) => !v)} className="admin-btn admin-btn-primary admin-btn-sm">
              📢 결과 발표{unpublished > 0 ? ` (미공개 변경 ${unpublished}명)` : ""}
            </button>
            {applicants.length > 0 && (
              <button
                onClick={() => { window.location.href = `/api/admin/trials/${campaign.id}/applicants/excel-download`; }}
                className="admin-btn admin-btn-secondary admin-btn-sm"
              >
                📊 엑셀
              </button>
            )}
            <button onClick={onClose} className="admin-modal-close-btn">✕</button>
          </div>
        </div>

        <div className="admin-modal-body" style={{ overflowY: "auto" }}>
          {showPublish && (
            <div style={{ border: "1px solid #f9a8d4", background: "#fdf2f8", borderRadius: 10, padding: "1rem", marginBottom: "1rem" }}>
              <p style={{ margin: "0 0 0.5rem", fontSize: "0.8rem", color: "#6b7280" }}>
                지금 상태를 지원자에게 결과로 공개하고, 공고 페이지 맨 위에 발표 공지를 올립니다.
                {campaign.results_published_at && ` (마지막 발표: ${new Date(campaign.results_published_at).toLocaleString("ko-KR")})`}
                <br />
                현재 상태별 인원: {stages.map((s) => `${s} ${counts[s] ?? 0}명`).join(" · ")}
              </p>
              <input className="admin-input" value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} placeholder="예) 1차 서류 합격자 발표" style={{ marginBottom: "0.5rem" }} />
              <textarea className="admin-textarea" value={pubBody} onChange={(e) => setPubBody(e.target.value)} rows={3} placeholder="공지 본문 (예: 1차 합격자에게는 1월 28일 배정 브랜드를 문자로 안내드립니다.)" />
              <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginTop: "0.5rem" }}>
                <label style={chk}><input type="checkbox" checked={pubPush} onChange={(e) => setPubPush(e.target.checked)} /> 지원자 전원에게 앱 푸시 보내기</label>
                <button onClick={publish} disabled={publishing} className="admin-btn admin-btn-primary admin-btn-sm">
                  {publishing ? "발표 중..." : "결과 발표하기"}
                </button>
              </div>
              <p style={{ margin: "0.5rem 0 0", fontSize: "0.72rem", color: "#9ca3af" }}>
                단계별로 지원자에게 보여줄 결과 문구는 모집 수정 화면에서 바꿀 수 있어요.
              </p>
            </div>
          )}

          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            {["전체", ...stages].map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                className="admin-btn admin-btn-sm"
                style={filter === s ? { background: "#111827", color: "#fff", borderColor: "#111827" } : undefined}
              >
                {s} {s === "전체" ? applicants.length : counts[s] ?? 0}
              </button>
            ))}
          </div>

          {loading ? (
            <div style={{ padding: "2rem", textAlign: "center", color: "#9ca3af" }}>불러오는 중...</div>
          ) : shown.length === 0 ? (
            <div className="admin-empty"><p className="admin-empty-title">지원자가 없습니다</p></div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table" style={{ minWidth: 1200 }}>
                <thead>
                  <tr>
                    <th>지원자</th>
                    <th>사진</th>
                    <th>신청 내용</th>
                    <th>영상</th>
                    {hasFee && <th>참가비·환불</th>}
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => {
                    const video = videoField ? (a.answers?.[videoField.key] as VideoValue | undefined) : undefined;
                    return (
                      <tr key={a.id} style={{ verticalAlign: "top" }}>
                        <td style={{ fontSize: "0.82rem", whiteSpace: "nowrap" }}>
                          <div style={{ fontWeight: 700 }}>{a.applicant_name ?? "—"}</div>
                          <div>{a.applicant_phone ?? ""}</div>
                          {isBelowAuditionQualification(a.answers) && (
                            <span style={{ display: "inline-block", marginTop: 4, fontSize: "0.68rem", fontWeight: 700, padding: "1px 6px", borderRadius: 9999, background: "#fef3c7", color: "#b45309" }}>
                              자격 미달
                            </span>
                          )}
                          <div style={{ fontSize: "0.68rem", color: "#9ca3af", marginTop: 4 }}>
                            신청 {fmt(a.applied_at)}{a.updated_at ? ` · 수정 ${fmt(a.updated_at)}` : ""}
                          </div>
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 4 }}>
                            {imageFields.map((f) => {
                              const url = a.image_urls?.[f.key];
                              return url ? (
                                <a key={f.key} href={url} target="_blank" rel="noreferrer" title={f.label}>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={url} alt={`${a.applicant_name ?? ""} ${f.label}`} style={{ width: 56, height: 72, objectFit: "cover", borderRadius: 6, border: "1px solid #e5e7eb" }} />
                                </a>
                              ) : (
                                <span key={f.key} style={{ width: 56, height: 72, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: "0.65rem", color: "#9ca3af", border: "1px dashed #e5e7eb", borderRadius: 6 }}>없음</span>
                              );
                            })}
                          </div>
                        </td>
                        <td style={{ fontSize: "0.76rem", lineHeight: 1.5, maxWidth: 420, wordBreak: "break-all" }}>
                          {infoFields.map((f) => {
                            const text = formatAnswer(f, a.answers?.[f.key]);
                            return text ? (
                              <div key={f.key}><span style={{ color: "#9ca3af" }}>{f.label}:</span> {text}</div>
                            ) : null;
                          })}
                        </td>
                        <td style={{ fontSize: "0.76rem", maxWidth: 160, wordBreak: "break-all" }}>
                          {video?.method === "link" ? (
                            <a href={video.link} target="_blank" rel="noreferrer" style={{ color: "#2563eb" }}>🔗 링크 열기</a>
                          ) : video?.method === "email" ? (
                            <span>✉️ 메일로 보냄</span>
                          ) : (
                            <span style={{ color: "#9ca3af" }}>—</span>
                          )}
                          <label style={{ ...chk, marginTop: 6 }}>
                            <input type="checkbox" checked={!!a.video_received_at}
                              onChange={(e) => patch(a, { videoReceived: e.target.checked }, { video_received_at: e.target.checked ? now() : null })} />
                            영상 받음
                          </label>
                        </td>
                        {hasFee && (
                          <td style={{ fontSize: "0.76rem" }}>
                            <label style={chk}>
                              <input type="checkbox" checked={!!a.deposit_confirmed_at}
                                onChange={(e) => patch(a, { depositConfirmed: e.target.checked }, { deposit_confirmed_at: e.target.checked ? now() : null })} />
                              입금 확인
                            </label>
                            <label style={{ ...chk, marginTop: 4 }}>
                              <input type="checkbox" checked={!!a.refunded_at}
                                onChange={(e) => patch(a, { refunded: e.target.checked }, { refunded_at: e.target.checked ? now() : null })} />
                              환불 완료
                            </label>
                            {a.refund_bank && (
                              <div style={{ marginTop: 6, color: "#374151", whiteSpace: "nowrap" }}>
                                {a.refund_bank} {revealed[a.id] ?? a.refund_account_masked}
                                <div>예금주 {a.refund_holder}</div>
                                {!revealed[a.id] && (
                                  <button onClick={() => reveal(a)} className="admin-btn admin-btn-sm" style={{ fontSize: "0.68rem", padding: "1px 6px", marginTop: 2 }}>계좌 보기</button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                        <td style={{ whiteSpace: "nowrap" }}>
                          <select
                            className="admin-input"
                            value={a.status}
                            onChange={(e) => patch(a, { status: e.target.value }, { status: e.target.value })}
                            style={{ fontSize: "0.78rem", padding: "0.3rem 0.4rem", width: 120 }}
                            aria-label={`${a.applicant_name ?? ""} 상태`}
                          >
                            {!stages.includes(a.status) && <option value={a.status}>{a.status}</option>}
                            {stages.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          <div style={{ fontSize: "0.68rem", marginTop: 4, color: a.status !== a.published_status ? "#b45309" : "#9ca3af" }}>
                            {a.published_status ? `공개된 결과: ${a.published_status}` : "아직 미공개"}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
