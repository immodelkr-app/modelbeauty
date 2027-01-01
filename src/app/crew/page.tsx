"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LOCATIONS, LOCATION_LABEL, canStartLive, isConfirmed, locationText, overlaps, slotParts, slotText, withAppLive } from "@/lib/external-activity";
import { compressImage } from "@/lib/compress-image";
import CrewPhotoPicker from "@/components/CrewPhotoPicker";
import CrewNotices from "./CrewNotices";
import SupplyForm, { type Supply } from "./SupplyForm";
import { crewMonth, monthKey, type Adjustment, type Closing } from "@/lib/crew-month";

const PLATFORM_LABEL: Record<string, string> = {
  youtube: "유튜브", naver: "네이버 쇼핑라이브", coupang: "쿠팡 라이브", grip: "그립", modelbeauty: "아임모델 라이브 앱",
  tiktok: "틱톡", band: "밴드", instagram: "인스타", etc: "기타",
};
const STATUS_LABEL: Record<string, string> = { requested: "승인 대기", rejected: "반려", scheduled: "예정", done: "완료", canceled: "취소" };
const STATUS_STYLE: Record<string, { background: string; color: string }> = {
  requested: { background: "#fff7ed", color: "#c2410c" },
  rejected: { background: "#fef2f2", color: "#dc2626" },
  scheduled: { background: "#dbeafe", color: "#1d4ed8" },
  done: { background: "#dcfce7", color: "#15803d" },
  canceled: { background: "#f3f4f6", color: "#6b7280" },
};
interface Busy { id: string; crew_label: string; scheduled_at: string; ended_at: string | null; status: string }

interface Channel { platform: string; live_stream_id: string | null; views: number | null; live_stream: { status: "upcoming" | "live" | "ended" } | null }
interface Broadcast {
  id: string;
  crew_label: string;
  title: string;
  memo: string | null;
  report_note: string | null;
  reported_at: string | null;
  vendor_id: string | null;
  cover_image_url: string | null;
  url: string | null;
  status: string;
  reject_reason: string | null;
  scheduled_at: string;
  ended_at: string | null;
  location_type: string;
  location_detail: string | null;
  vendor: { name: string } | null;
  isLiveHost: boolean;
  supply: Supply;
  channels: Channel[];
  orders: { count: number; items: string[]; hasSales: boolean; crewSales: number | null; myFee: { amount: number; tax: number } | null; unpaid: number; unshipped: number };
}

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const payStatus = (c: Closing) => (c.paid_at ? "지급완료" : c.net > 0 ? `마감 · ${Number(c.pay_date.slice(5, 7))}/${Number(c.pay_date.slice(8))} 지급 예정` : "마감 · 지급 없음");
const pad = (n: number) => String(n).padStart(2, "0");
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
// 앱 시청자·매출은 자동 집계라 크루가 조회수를 넣지 않는다
const isAutoChannel = (c: Channel) => !!c.live_stream_id || c.platform === "modelbeauty";
const CREW_PLATFORMS = ["modelbeauty", "youtube", "tiktok", "instagram", "band", "etc"]; // 네이버·쿠팡·그립은 당분간 미사용 (기존 방송에 있으면 아래에서 그대로 표시)
const EMPTY_SCHEDULE = { crew_label: "", title: "", scheduled_at: "", ended_at: "", vendor_id: "", location_type: "studio", location_detail: "", platforms: [] as string[], url: "", memo: "", cover_image_url: "" };
const when = (b: Broadcast) => {
  const d = new Date(b.scheduled_at);
  const day = d.toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "short" });
  const t = (x: Date) => x.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${day} ${t(d)}${b.ended_at ? ` ~ ${t(new Date(b.ended_at))}` : ""}`;
};

// 내 정산금은 원천세 3.3%를 뺀 실제 입금액 (공제 내역은 관리자 화면에만 표시)
function FeeReceipt({ b }: { b: Broadcast }) {
  const f = b.orders.myFee;
  if (!f) return null;
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 };
  return (
    <div style={{ margin: "0.75rem 0", padding: "0.8rem 0.9rem", borderRadius: 12, background: "#fdf2f8", color: "#374151", fontSize: "0.9rem", fontVariantNumeric: "tabular-nums" }}>
      <div style={{ ...row, fontWeight: 700, color: "#111827" }}>
        <span>내 정산금</span>
        <span style={{ fontSize: "1.2rem", fontWeight: 800, color: "#be185d", whiteSpace: "nowrap" }}>{won(f.amount - f.tax)}</span>
      </div>
    </div>
  );
}

const YOUTUBE_HINT = "개인 유튜브로 방송하면 그 방송에서 [공유] > [링크 복사]한 링크를 넣어주세요. 조회수가 자동으로 나옵니다. 아임모델 채널 방송은 비워두면 됩니다.";

const card: React.CSSProperties = { background: "#fff", borderRadius: 16, padding: "1rem", boxShadow: "0 1px 3px rgba(0,0,0,0.06)" };
const monthBtn: React.CSSProperties = { minHeight: 44, padding: "0 0.8rem", border: "1px solid #d1d5db", borderRadius: 10, background: "#fff", color: "#374151", fontSize: "0.9rem", fontWeight: 700, cursor: "pointer" };
const input: React.CSSProperties = { width: "100%", padding: "0.7rem", fontSize: "1rem", border: "1px solid #d1d5db", borderRadius: 10, boxSizing: "border-box" };

export default function CrewHomePage() {
  const [crew, setCrew] = useState<{ name: string; nickname: string } | null>(null);
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [adjustments, setAdjustments] = useState<Adjustment[]>([]);
  const [closings, setClosings] = useState<Closing[]>([]);
  const [deposits, setDeposits] = useState<{ name: string; amount: number }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"upcoming" | "past">("upcoming");
  const [ago, setAgo] = useState(0); // 내 매출에서 보는 달: 1 지난달, 0 이번 달, -1 다음 달
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ scheduled_at: "", ended_at: "", note: "", url: "", views: {} as Record<string, string> });
  const [saving, setSaving] = useState(false);
  const [labels, setLabels] = useState<string[]>([]);
  const [orderLinks, setOrderLinks] = useState<{ slug: string; label: string; joint: boolean }[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [vendors, setVendors] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState<Busy[]>([]);
  const [locationNames, setLocationNames] = useState(LOCATION_LABEL);
  const [needLink, setNeedLink] = useState<{ id: string; action: "start" | "relink"; error: string; url: string } | null>(null); // 유튜브 방송을 못 찾아 링크를 직접 받는 중
  const [schedule, setSchedule] = useState<Broadcast | "new" | null>(null);
  const [photo, setPhoto] = useState<string | null | undefined>(undefined); // undefined = 아직 못 불러옴
  const [sForm, setSForm] = useState(EMPTY_SCHEDULE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/crew/broadcasts");
      const result = await res.json();
      if (result.success) {
        setCrew(result.data.crew);
        setBroadcasts(result.data.broadcasts);
        setAdjustments(result.data.adjustments);
        setClosings(result.data.closings);
        setDeposits(result.data.deposits);
        setLabels(result.data.labels);
        setOrderLinks(result.data.orderLinks);
        setVendors(result.data.vendors);
        setBusy(result.data.busy);
        setLocationNames(result.data.locationNames);
        setError(null);
      } else setError(result.error ?? "불러올 수 없습니다.");
    } catch {
      setError("네트워크 오류가 발생했습니다.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    fetch("/api/crew/photo").then((r) => r.json()).then((r) => r.success && setPhoto(r.data.photoUrl)).catch(() => {});
  }, []);

  // 오늘 0시 이후 시작 = 예정 탭 (오늘 방송은 끝나도 예정 탭에서 바로 결과 입력 가능)
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const upcoming = broadcasts.filter((b) => Date.parse(b.scheduled_at) >= todayStart.getTime());
  // 고른 달의 내 매출 (확정 방송만, 입금완료된 주문 기준). 방송은 두 달치만 받아오므로 지난달~다음 달만 넘겨 보고, 더 이전은 월 정산서로 본다
  const m = crewMonth(broadcasts, monthKey(ago), adjustments, closings);
  const planned = broadcasts.filter((b) => isConfirmed(b.status) && monthKey(0, new Date(b.scheduled_at)) === m.key).length;
  const past = broadcasts.filter((b) => Date.parse(b.scheduled_at) < todayStart.getTime()).reverse();
  const list = tab === "upcoming" ? upcoming : past;

  const copyLink = async (slug: string) => {
    const url = `https://www.modelbeauty.kr/live-order${slug && `/${slug}`}`; // 빈값 = 통합 주문서
    try {
      await navigator.clipboard.writeText(url);
      setCopied(slug);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      prompt("아래 주소를 길게 눌러 복사하세요.", url); // 일부 인앱 브라우저는 자동 복사를 막는다
    }
  };

  const openResult = (b: Broadcast) => {
    setEditing(b.id);
    setForm({
      scheduled_at: toLocalInput(b.scheduled_at),
      ended_at: b.ended_at ? toLocalInput(b.ended_at) : "",
      note: b.report_note ?? "",
      url: b.url ?? "",
      views: Object.fromEntries(b.channels.filter((c) => !isAutoChannel(c)).map((c) => [c.platform, c.views?.toString() ?? ""])),
    });
  };

  const saveResult = async (id: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/api/crew/broadcasts/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : "",
          ended_at: form.ended_at ? new Date(form.ended_at).toISOString() : "",
          note: form.note,
          url: form.url,
          views: Object.entries(form.views).map(([platform, views]) => ({ platform, views })),
        }),
      });
      const result = await res.json();
      if (result.success) {
        setEditing(null);
        load();
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const openSchedule = (b: Broadcast | "new") => {
    setSchedule(b);
    setSForm(
      b === "new"
        ? { ...EMPTY_SCHEDULE, crew_label: labels[0] ?? "" }
        : {
            crew_label: b.crew_label, title: b.title, scheduled_at: toLocalInput(b.scheduled_at), ended_at: b.ended_at ? toLocalInput(b.ended_at) : "",
            vendor_id: b.vendor_id ?? "", location_type: b.location_type, location_detail: b.location_detail ?? "",
            platforms: b.channels.map((c) => c.platform), url: b.url ?? "", memo: b.memo ?? "", cover_image_url: b.cover_image_url ?? "",
          }
    );
  };

  // 신청 화면: 고른 날짜(없으면 앞으로 전체)의 이미 찬 시간대와 겹침 여부
  const busySlots = busy.filter((s) => (schedule === "new" || s.id !== schedule?.id) && (sForm.scheduled_at ? toLocalInput(s.scheduled_at).slice(0, 10) === sForm.scheduled_at.slice(0, 10) : Date.parse(s.scheduled_at) >= todayStart.getTime()));
  const mySlot = sForm.scheduled_at && sForm.ended_at > sForm.scheduled_at ? { scheduled_at: new Date(sForm.scheduled_at).toISOString(), ended_at: new Date(sForm.ended_at).toISOString() } : null;
  const taken = mySlot ? busy.find((s) => (schedule === "new" || s.id !== schedule?.id) && isConfirmed(s.status) && overlaps(s, mySlot)) : undefined;
  const needsApproval = schedule === "new" || (!!schedule && (schedule.status !== "scheduled" || sForm.scheduled_at !== toLocalInput(schedule.scheduled_at) || sForm.ended_at !== (schedule.ended_at ? toLocalInput(schedule.ended_at) : "") || (withAppLive(sForm.platforms).includes("modelbeauty") && !schedule.channels.some((c) => c.platform === "modelbeauty"))));

  const setLive = async (b: Broadcast, action: "start" | "end" | "relink", url = "") => {
    if (!url && !confirm(action === "relink" ? "유튜브에서 방송을 새로 켰나요? 지금 방송 중인 영상을 다시 찾아 연결합니다."
      : action === "start"
      ? `"${b.title}" 방송을 시작할까요?\n프리즘에서 송출을 먼저 켰는지 확인해주세요. 유튜브 방송은 자동으로 찾아 연결합니다. 알림을 신청한 고객에게 방송 시작 알림이 갑니다.`
      : `"${b.title}" 방송을 정말 종료할까요?\n종료하면 고객 화면에서 방송이 끝나고, 다시 켜려면 관리자에게 요청해야 합니다.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/crew/broadcasts/${b.id}/live`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, url }) });
      const result = await res.json();
      setNeedLink(result.needLink ? { id: b.id, action: action as "start" | "relink", error: result.error, url } : null);
      if (!result.success && !result.needLink) alert(result.error);
      if (result.success && action === "relink") alert("새 영상으로 연결했습니다.");
      await load();
    } catch {
      alert("인터넷 연결을 확인하고, 새로고침해서 방송 상태를 확인해주세요.");
    } finally {
      setSaving(false);
    }
  };

  const uploadCover = async (file: File | undefined) => {
    if (!file) return;
    setSaving(true);
    try {
      const fd = new FormData();
      const blob = await compressImage(file);
      fd.append("file", new File([blob], "cover", { type: blob.type }));
      const result = await (await fetch("/api/admin/upload", { method: "POST", body: fd })).json();
      if (result.success) setSForm((f) => ({ ...f, cover_image_url: result.url }));
      else alert(result.error);
    } catch {
      alert("사진을 올리지 못했습니다. 다른 사진으로 다시 시도해주세요.");
    } finally {
      setSaving(false);
    }
  };

  const submitSchedule = async (cancel = false) => {
    if (!schedule) return;
    if (cancel && !confirm("이 방송을 취소할까요? 취소한 방송은 관리자만 되돌릴 수 있습니다.")) return;
    setSaving(true);
    try {
      const isNew = schedule === "new";
      const res = await fetch(isNew ? "/api/crew/broadcasts" : `/api/crew/broadcasts/${schedule.id}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          cancel
            ? { cancel: true }
            : {
                ...sForm,
                scheduled_at: sForm.scheduled_at ? new Date(sForm.scheduled_at).toISOString() : "",
                ended_at: sForm.ended_at ? new Date(sForm.ended_at).toISOString() : null,
              }
        ),
      });
      const result = await res.json();
      if (result.success) {
        setSchedule(null);
        setTab("upcoming");
        load();
        if (!cancel && needsApproval) alert("신청했습니다. 관리자가 승인하면 확정됩니다.");
      } else alert(result.error ?? "저장에 실패했습니다.");
    } catch {
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSaving(false);
    }
  };

  const setS = (k: Exclude<keyof typeof EMPTY_SCHEDULE, "platforms">) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setSForm((f) => ({ ...f, [k]: e.target.value }));
  const field: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 4, fontSize: "0.85rem", color: "#374151", fontWeight: 600 };

  return (
    // 기재 중엔 하단 여백을 크게: 카톡 인앱브라우저 등은 키보드가 화면을 덮기만 하고 줄여주지 않아 아래 입력칸·버튼까지 스크롤이 안 됨
    <main style={{ maxWidth: 480, margin: "0 auto", padding: `1.25rem 1rem ${editing ? "60vh" : "3rem"}` }}>
      <header style={{ marginBottom: "1rem" }}>
        <p style={{ margin: 0, fontSize: "0.85rem", color: "#6b7280" }}>IM MODEL 크루</p>
        <h1 style={{ margin: "0.15rem 0 0", fontSize: "1.4rem" }}>{crew ? `${crew.nickname}님의 방송` : "크루 홈"}</h1>
      </header>

      {loading && !crew ? (
        <p style={{ textAlign: "center", color: "#9ca3af", padding: "3rem 0" }}>불러오는 중...</p>
      ) : error ? (
        <div style={{ ...card, textAlign: "center", padding: "2rem 1rem" }}>
          <p style={{ margin: "0 0 1rem", fontSize: "1rem" }}>{error}</p>
          <Link href="/" style={{ color: "#db2777", fontWeight: 700 }}>아임모델 라이브 홈으로</Link>
        </div>
      ) : (
        <>
          <CrewNotices />
          {photo !== undefined && (
            <section aria-label="내 고정 사진" style={{ ...card, marginBottom: "0.75rem" }}>
              <h2 style={{ margin: "0 0 0.6rem", fontSize: "1.05rem" }}>📷 내 고정 사진</h2>
              <CrewPhotoPicker photoUrl={photo} endpoint="/api/crew/photo" name={crew?.nickname ?? "크루"} onSaved={setPhoto} />
              <p style={{ margin: "0.6rem 0 0", fontSize: "0.8rem", color: "#6b7280" }}>앱 메인의 방송 배너에 나오는 사진입니다. 한 번 올리면 모든 방송에 쓰입니다. 얼굴이 가운데 오는 사진이 좋아요.</p>
            </section>
          )}
          <section aria-label="내 매출" style={{ ...card, marginBottom: "0.75rem" }}>
            <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.05rem" }}>💰 내 매출</h2>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8, marginBottom: "0.5rem" }}>
              {ago < 1 ? <button onClick={() => setAgo(ago + 1)} style={{ ...monthBtn, justifySelf: "start" }}>‹ {Number(monthKey(ago + 1).slice(5))}월</button> : <span />}
              <div aria-live="polite" style={{ textAlign: "center", color: "#111827" }}>
                <div style={{ fontSize: "1.35rem", fontWeight: 800 }}>{m.label}</div>
                <div style={{ fontSize: "0.78rem", color: "#6b7280" }}>{ago === 0 ? "이번 달" : ago > 0 ? "지난달" : "다음 달"}</div>
              </div>
              {ago > -1 ? <button onClick={() => setAgo(ago - 1)} style={{ ...monthBtn, justifySelf: "end" }}>{Number(monthKey(ago - 1).slice(5))}월 ›</button> : <span />}
            </div>
            <div style={{ background: "#fdf2f8", borderRadius: 12, padding: "1rem", fontSize: "0.9rem", color: "#4b5563", lineHeight: 1.7, fontVariantNumeric: "tabular-nums" }}>
              <div>내 정산금</div>
              <div style={{ fontSize: "1.9rem", lineHeight: 1.3, fontWeight: 800, color: m.net < 0 ? "#dc2626" : "#be185d" }}>{won(m.net)}</div>
              {m.closing && <div style={{ fontWeight: 700, color: "#15803d" }}>{payStatus(m.closing)}</div>}
              {m.pending > 0 && <div style={{ color: "#b45309" }}>정산금 확인 중 {m.pending}건</div>}
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #fbcfe8" }}>
                {[
                  { label: ago < 0 ? "예정 방송" : "방송", value: `${ago < 0 ? planned : m.list.length}회` },
                  { label: "크루판매 매출", value: won(m.crewSales) },
                  ...(m.adjust !== 0 || m.carry !== 0 ? [{ label: "방송 정산금", n: m.fee - m.tax }, { label: "환불·차감", n: m.adjust }, { label: "지난달 이월", n: m.carry }].filter((r) => r.n !== 0).map((r) => ({ label: r.label, value: won(r.n), minus: r.n < 0 })) : []),
                ].map((r) => (
                  <div key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span>{r.label}</span>
                    <span style={{ fontWeight: 600, whiteSpace: "nowrap", color: "minus" in r && r.minus ? "#dc2626" : "#111827" }}>{r.value}</span>
                  </div>
                ))}
              </div>
            </div>
            <p style={{ margin: "0.5rem 0 0", fontSize: "0.75rem", color: "#6b7280" }}>입금이 확인된 주문 기준입니다. 크루판매 매출은 업체 물건값을 뺀 금액이고, 그중 내 몫이 내 정산금입니다.</p>
            {deposits.length > 0 && (
              <div style={{ marginTop: 8, padding: "0.75rem", borderRadius: 12, background: "#f9fafb", fontSize: "0.82rem", color: "#4b5563", lineHeight: 1.6 }}>
                <div style={{ fontWeight: 700, color: "#111827" }}>업체 예치금</div>
                {deposits.map((d) => (
                  <div key={d.name} style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 4 }}>
                    <span>{d.name}</span>
                    <span style={{ fontWeight: 600, whiteSpace: "nowrap", color: d.amount < 0 ? "#dc2626" : "#111827" }}>{won(d.amount)}</span>
                  </div>
                ))}
                <p style={{ margin: "4px 0 0", fontSize: "0.75rem", color: "#6b7280" }}>업체에 맡겨둔 금액으로, 내 정산금에는 포함되지 않습니다.</p>
              </div>
            )}
            {closings.length > 0 && (
              <details style={{ marginTop: "0.6rem", fontSize: "0.85rem", color: "#374151" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>월 정산서 {closings.length}건</summary>
                {closings.map((c) => (
                  <div key={c.id} style={{ padding: "0.6rem 0", borderTop: "1px solid #f3f4f6", fontVariantNumeric: "tabular-nums" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: 700, color: "#111827" }}><span>{c.year_month.replace("-", "년 ")}월 정산</span><span>{payStatus(c)}</span></div>
                    {[
                      ...c.lines.map((l) => ({ label: `${l.date.slice(5)} ${l.label}${l.late ? ` (지난 정산 정정 · ${l.note})` : ""}`, amount: l.amount - l.tax })),
                      ...c.entries.map((e) => ({ label: `${e.entry_date.slice(5)} ${e.reason}`, amount: e.amount })),
                      ...(c.carry ? [{ label: "지난달 이월", amount: c.carry }] : []),
                    ].map((r, i) => (
                      <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>{r.label}</span><span style={{ whiteSpace: "nowrap", color: r.amount < 0 ? "#dc2626" : undefined }}>{won(r.amount)}</span></div>
                    ))}
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: 800, color: c.net < 0 ? "#dc2626" : "#be185d" }}><span>{c.net < 0 ? "다음 달로 이월" : "지급액"}</span><span>{won(c.net)}</span></div>
                  </div>
                ))}
              </details>
            )}
            {m.entries.length > 0 && (
              <details style={{ marginTop: "0.6rem", fontSize: "0.85rem", color: "#374151" }}>
                <summary style={{ cursor: "pointer", fontWeight: 700 }}>{m.label} 환불·차감 기록 {m.entries.length}건</summary>
                <ul style={{ margin: "0.4rem 0 0", padding: 0, listStyle: "none" }}>
                  {m.entries.map((a) => (
                    <li key={a.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "0.4rem 0", borderTop: "1px solid #f3f4f6" }}>
                      <span>{a.entry_date} · {a.reason}</span>
                      <b style={{ whiteSpace: "nowrap", color: a.amount < 0 ? "#dc2626" : "#111827" }}>{won(a.amount)}</b>
                    </li>
                  ))}
                </ul>
                <p style={{ margin: "0.3rem 0 0", fontSize: "0.75rem", color: "#6b7280" }}>정산금이 마이너스면 다음 달로 넘어가 이후 방송 정산금에서 정리됩니다.</p>
              </details>
            )}
          </section>
          <Link href="/crew/orders" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>📝 주문내역 · 카드 링크 보내기 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>방송 주문은 여기서</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link href="/crew/shipping" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>📦 배송 관리 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>주소 확인 · 송장 입력</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link href="/crew/returns" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>↩️ 반품·환불 신청 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>신청 · 처리 상태 확인</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link href="/crew/payments" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>💳 개인결제 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>방송 외 판매용 · 방송 매출에 안 들어감</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <Link href="/crew/referrals" style={{ ...card, display: "flex", justifyContent: "space-between", marginBottom: "0.75rem", fontWeight: 700, color: "#111827", textDecoration: "none" }}>
            <span>🛍️ 상품 추천 링크 <span style={{ fontWeight: 400, fontSize: "0.85rem", color: "#6b7280" }}>링크 공유하고 수수료 받기</span></span>
            <span aria-hidden="true">›</span>
          </Link>
          <section aria-label="내 주문서 링크" style={{ ...card, marginBottom: "0.75rem", color: "#111827" }}>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>🔗 내 주문서 링크</h2>
            {[...orderLinks.map((l) => ({ ...l, note: l.joint ? "공동 방송용" : "단독 방송용" })), { slug: "", label: "통합 주문서", note: "고객이 크루 선택 · 프로필용" }].map((l) => (
              <div key={l.slug} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: "0.6rem" }}>
                <a href={`/live-order${l.slug && `/${l.slug}`}`} target="_blank" rel="noreferrer" style={{ color: "#111827", fontWeight: 700 }}>
                  {l.label} <span style={{ fontWeight: 400, fontSize: "0.82rem", color: "#6b7280" }}>{l.note}</span>
                </a>
                <button onClick={() => copyLink(l.slug)} style={{ flexShrink: 0, padding: "0.5rem 0.9rem", border: 0, borderRadius: 10, background: "var(--mb-gradient)", color: "#fff", fontWeight: 700, cursor: "pointer" }}>{copied === l.slug ? "복사됨 ✓" : "복사"}</button>
              </div>
            ))}
            <p style={{ margin: "0.6rem 0 0", fontSize: "0.78rem", color: "#6b7280" }}>방송 종료 2시간 뒤까지 주문을 받고, 이후 다음 방송으로 자동으로 바뀝니다. 링크는 그대로입니다. 2시간이 지난 주문은 통합 주문서의 지난 방송에서 7일 뒤까지 넣을 수 있습니다. 방송 중에는 고객이 크루를 잘못 고르지 않게 내 링크를 알려주세요.</p>
          </section>
          <button
            onClick={() => openSchedule("new")}
            style={{ width: "100%", padding: "0.9rem", marginBottom: "0.75rem", borderRadius: 12, border: "2px dashed #db2777", background: "#fff", color: "#db2777", fontWeight: 700, fontSize: "1rem", cursor: "pointer" }}
          >
            + 방송 일정 신청
          </button>
          <div role="tablist" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, background: "#e5e7eb", padding: 4, borderRadius: 12, marginBottom: "1rem" }}>
            {([["upcoming", `오늘·예정 (${upcoming.length})`], ["past", `지난 방송 (${past.length})`]] as const).map(([k, l]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                style={{ padding: "0.65rem", fontSize: "0.95rem", fontWeight: 700, border: 0, borderRadius: 9, cursor: "pointer", background: tab === k ? "#fff" : "transparent", color: tab === k ? "#111827" : "#6b7280" }}
              >
                {l}
              </button>
            ))}
          </div>

          {list.length === 0 && <p style={{ ...card, textAlign: "center", color: "#9ca3af" }}>{tab === "upcoming" ? "예정된 방송이 없습니다" : "최근 두 달간 지난 방송이 없습니다"}</p>}

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {list.map((b) => {
              const started = Date.parse(b.scheduled_at) <= Date.now();
              const editableChannels = b.channels.filter((c) => !isAutoChannel(c));
              const missing = !b.reported_at;
              const app = isConfirmed(b.status) ? b.channels.find((c) => c.live_stream) : undefined;
              const live = app?.live_stream?.status;
              return (
                <article key={b.id} style={{ ...card, opacity: b.status === "canceled" || b.status === "rejected" ? 0.7 : 1 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "flex-start" }}>
                    <div>
                      <p style={{ margin: 0, fontSize: "0.85rem", color: "#db2777", fontWeight: 700 }}>{when(b)}</p>
                      <h2 style={{ margin: "0.2rem 0", fontSize: "1.1rem" }}>{b.title}</h2>
                    </div>
                    <span style={{ flexShrink: 0, fontSize: "0.75rem", fontWeight: 700, padding: "3px 9px", borderRadius: 999, ...(STATUS_STYLE[b.status] ?? STATUS_STYLE.canceled) }}>
                      {STATUS_LABEL[b.status] ?? b.status}
                    </span>
                  </div>

                  {b.status === "requested" && <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "#c2410c" }}>관리자 승인을 기다리는 중입니다. 아직 확정된 일정이 아닙니다.</p>}
                  {b.status === "rejected" && <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem", color: "#dc2626", whiteSpace: "pre-wrap" }}>반려 사유: {b.reject_reason || "관리자에게 문의해주세요."}</p>}

                  <dl style={{ display: "grid", gridTemplateColumns: "5.75rem 1fr", gap: "0.3rem 0.5rem", margin: "0.5rem 0", fontSize: "0.92rem" }}>
                    <dt style={{ color: "#6b7280" }}>방송</dt><dd style={{ margin: 0, fontWeight: 600 }}>{b.crew_label}</dd>
                    <dt style={{ color: "#6b7280" }}>브랜드</dt><dd style={{ margin: 0, fontWeight: 600 }}>{b.vendor?.name ?? "-"}</dd>
                    <dt style={{ color: "#6b7280" }}>장소</dt><dd style={{ margin: 0 }}>{locationText(b.location_type, b.location_detail, locationNames)}</dd>
                    <dt style={{ color: "#6b7280" }}>채널</dt>
                    <dd style={{ margin: 0 }}>
                      {b.channels.map((c) => (
                        <div key={c.platform}>
                          {PLATFORM_LABEL[c.platform] ?? c.platform}
                          {started && (isAutoChannel(c) || c.views != null) && (
                            <span style={{ color: isAutoChannel(c) ? "#2563eb" : "#374151", fontSize: "0.85rem" }}>
                              {" · "}
                              {isAutoChannel(c) ? "자동 집계" : `조회 ${(c.views ?? 0).toLocaleString("ko-KR")}`}
                            </span>
                          )}
                        </div>
                      ))}
                    </dd>
                    {b.report_note && (
                      <>
                        <dt style={{ color: "#6b7280" }}>특이사항</dt>
                        <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{b.report_note}</dd>
                      </>
                    )}
                    {b.orders.count > 0 && (
                      <>
                        <dt style={{ color: "#6b7280" }}>주문</dt>
                        <dd style={{ margin: 0 }}>{b.orders.count}건{b.orders.unpaid ? ` · 미입금 ${b.orders.unpaid}건` : ""}</dd>
                        {b.orders.crewSales != null && (
                          <>
                            <dt style={{ color: "#6b7280" }}>크루판매 매출</dt>
                            <dd style={{ margin: 0 }}>{won(b.orders.crewSales)}</dd>
                          </>
                        )}
                      </>
                    )}
                  </dl>
                  {b.orders.count > 0 && <FeeReceipt b={b} />}
                  {started && isConfirmed(b.status) && <SupplyForm id={b.id} supply={b.supply} reload={load} />}

                  {!b.isLiveHost && (live === "upcoming" || live === "live") && <p style={{ margin: "0 0 0.6rem", fontSize: "0.85rem", color: "#4b5563" }}>공동 방송의 앱 라이브 시작·종료는 대표 크루 화면에서 합니다.</p>}
                  {b.isLiveHost && live === "upcoming" && (canStartLive(b)
                    ? <button onClick={() => setLive(b, "start")} disabled={saving} style={{ width: "100%", padding: "0.9rem", marginBottom: "0.6rem", borderRadius: 12, border: 0, background: "#dc2626", color: "#fff", fontWeight: 700, fontSize: "1.05rem", cursor: "pointer" }}>🔴 앱 라이브 시작</button>
                    : Date.parse(b.scheduled_at) > Date.now() && <p style={{ margin: "0 0 0.6rem", fontSize: "0.85rem", color: "#4b5563" }}>앱 라이브가 준비되었습니다. 방송 1시간 전부터 시작 버튼이 나옵니다.</p>)}
                  {live === "live" && (
                    <div style={{ display: "grid", gridTemplateColumns: b.isLiveHost ? "1fr 1fr" : "1fr", gap: 8, marginBottom: "0.6rem" }}>
                      <a href={`/live/${app!.live_stream_id}`} style={{ padding: "0.8rem", borderRadius: 12, background: "#fef2f2", color: "#dc2626", fontWeight: 700, textAlign: "center", textDecoration: "none" }}>🔴 방송 중 보기</a>
                      {b.isLiveHost && <button onClick={() => setLive(b, "end")} disabled={saving} style={{ padding: "0.8rem", borderRadius: 12, border: 0, background: "#111827", color: "#fff", fontWeight: 700, fontSize: "1rem", cursor: "pointer" }}>방송 종료</button>}
                    </div>
                  )}
                  {b.isLiveHost && live === "live" && b.channels.some((c) => c.platform === "youtube") && (
                    <button onClick={() => setLive(b, "relink")} disabled={saving} style={{ width: "100%", minHeight: 44, marginBottom: "0.6rem", borderRadius: 12, border: "1px solid #d1d5db", background: "#fff", color: "#374151", fontWeight: 700, cursor: "pointer" }}>🔄 영상이 안 나오면 유튜브 다시 연결</button>
                  )}
                  {needLink?.id === b.id && (
                    <form onSubmit={(e) => { e.preventDefault(); setLive(b, needLink.action, needLink.url.trim()); }} style={{ display: "grid", gap: 8, marginBottom: "0.6rem", padding: "0.8rem", borderRadius: 12, background: "#fff7ed", border: "1px solid #fdba74" }}>
                      <p role="alert" style={{ margin: 0, fontSize: "0.9rem", color: "#9a3412" }}>{needLink.error}</p>
                      <input style={input} type="url" required aria-label="유튜브 방송 링크" placeholder="유튜브 방송 링크 붙여넣기" value={needLink.url} onChange={(e) => setNeedLink({ ...needLink, url: e.target.value })} />
                      <button disabled={saving} style={{ minHeight: 48, border: 0, borderRadius: 12, background: "#dc2626", color: "#fff", fontSize: "1rem", fontWeight: 700, cursor: "pointer" }}>{saving ? "연결 중..." : "이 링크로 연결"}</button>
                    </form>
                  )}
                  {["requested", "rejected", "scheduled"].includes(b.status) && !b.reported_at && live !== "live" && live !== "ended" && (
                    <button onClick={() => openSchedule(b)} style={{ float: "right", padding: "0.35rem 0.75rem", borderRadius: 8, border: "1px solid #d1d5db", background: "#fff", fontSize: "0.85rem" }}>
                      {b.status === "rejected" ? "고쳐서 다시 신청" : "일정 수정"}
                    </button>
                  )}
                  {b.url && <a href={b.url} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", fontSize: "0.9rem", color: "#2563eb", marginBottom: "0.5rem" }}>방송 링크 열기 ↗</a>}

                  {started && isConfirmed(b.status) && (
                    editing === b.id ? (
                      <div style={{ borderTop: "1px solid #f3f4f6", paddingTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                        <p style={{ margin: 0, fontWeight: 700, fontSize: "0.95rem" }}>실제 방송 시간</p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
                          <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                            시작
                            <input style={input} type="datetime-local" value={form.scheduled_at} onChange={(e) => setForm((f) => ({ ...f, scheduled_at: e.target.value }))} />
                          </label>
                          <label style={{ fontSize: "0.8rem", color: "#6b7280" }}>
                            종료
                            <input style={input} type="datetime-local" value={form.ended_at} min={form.scheduled_at || undefined} onChange={(e) => setForm((f) => ({ ...f, ended_at: e.target.value }))} />
                          </label>
                        </div>
                        {editableChannels.length > 0 && (
                          <>
                            <p style={{ margin: "0.25rem 0 0", fontWeight: 700, fontSize: "0.95rem" }}>채널별 조회수</p>
                            {editableChannels.map((c) => (
                              <label key={c.platform} style={{ display: "grid", gridTemplateColumns: "7.5rem 1fr", alignItems: "center", gap: 8, fontSize: "0.9rem" }}>
                                {PLATFORM_LABEL[c.platform] ?? c.platform}
                                <input style={input} inputMode="numeric" placeholder="조회수" value={form.views[c.platform] ?? ""} onChange={(e) => setForm((f) => ({ ...f, views: { ...f.views, [c.platform]: e.target.value } }))} />
                              </label>
                            ))}
                          </>
                        )}
                        <label style={{ fontWeight: 700, fontSize: "0.95rem", display: "flex", flexDirection: "column", gap: 4 }}>
                          방송 링크 (선택)
                          <input style={{ ...input, fontWeight: 400 }} inputMode="url" value={form.url} onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))} placeholder="https://youtu.be/..." />
                          {b.channels.some((c) => c.platform === "youtube") && <span style={{ fontWeight: 400, fontSize: "0.78rem", color: "#6b7280" }}>{YOUTUBE_HINT}</span>}
                        </label>
                        <label style={{ fontWeight: 700, fontSize: "0.95rem", display: "flex", flexDirection: "column", gap: 4 }}>
                          특이사항
                          <textarea style={{ ...input, minHeight: 90, fontWeight: 400 }} maxLength={2000} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="현장 이슈, 고객 반응, 재고·업체 요청 등" />
                        </label>
                        <p style={{ margin: 0, fontSize: "0.78rem", color: "#6b7280" }}>매출은 입력하지 않아도 됩니다. 주문은 자동으로 집계됩니다.</p>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
                          <button onClick={() => setEditing(null)} style={{ padding: "0.8rem", borderRadius: 10, border: "1px solid #d1d5db", background: "#fff", fontSize: "1rem" }}>취소</button>
                          <button onClick={() => saveResult(b.id)} disabled={saving} style={{ padding: "0.8rem", borderRadius: 10, border: 0, background: "#db2777", color: "#fff", fontWeight: 700, fontSize: "1rem" }}>{saving ? "저장 중..." : "기재 완료"}</button>
                        </div>
                      </div>
                    ) : (
                      <button onClick={() => openResult(b)} style={{ width: "100%", padding: "0.8rem", borderRadius: 10, border: 0, fontWeight: 700, fontSize: "1rem", background: missing ? "#db2777" : "#f3f4f6", color: missing ? "#fff" : "#374151" }}>
                        {missing ? "방송 결과 기재하기" : "기재 내용 수정"}
                      </button>
                    )
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}

      {schedule && (
        <div role="dialog" aria-modal="true" aria-label={schedule === "new" ? "방송 일정 신청" : "방송 일정 수정"} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 50 }}>
          <div style={{ background: "#fff", width: "100%", maxWidth: 480, maxHeight: "92dvh", overflowY: "auto", borderRadius: "18px 18px 0 0", padding: "1.25rem 1rem 1.5rem", display: "flex", flexDirection: "column", gap: "0.8rem" }}>
            <div style={{ position: "sticky", top: "-1.25rem", zIndex: 1, background: "#fff", margin: "-1.25rem -1rem 0", padding: "1.1rem 1rem 0.6rem", borderBottom: "1px solid #f3f4f6", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={{ margin: 0, fontSize: "1.15rem" }}>{schedule === "new" ? "방송 일정 신청" : "방송 일정 수정"}</h2>
              <button onClick={() => setSchedule(null)} aria-label="닫기" style={{ border: 0, background: "none", fontSize: "1.4rem", cursor: "pointer" }}>✕</button>
            </div>

            {schedule === "new" && labels.length > 1 && (
              <label style={field}>
                방송 크루 이름
                <select style={input} value={sForm.crew_label} onChange={setS("crew_label")}>
                  {labels.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <span style={{ fontWeight: 400, fontSize: "0.75rem", color: "#6b7280" }}>고객이 주문서에서 고르는 이름과 같아야 주문이 연결됩니다.</span>
              </label>
            )}
            <label style={field}>
              방송 제목
              <input style={input} value={sForm.title} onChange={setS("title")} maxLength={200} placeholder="예: 겨울 니트 특가 라이브" />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 8 }}>
              <label style={field}>
                시작 (필수)
                <input style={input} type="datetime-local" value={sForm.scheduled_at} onChange={setS("scheduled_at")} />
              </label>
              <label style={field}>
                종료 (필수)
                <input style={input} type="datetime-local" value={sForm.ended_at} onChange={setS("ended_at")} min={sForm.scheduled_at || undefined} />
              </label>
              <div style={{ background: "#f9fafb", borderRadius: 10, padding: "0.65rem 0.75rem", fontSize: "0.85rem", color: "#374151", lineHeight: 1.6 }}>
                {[
                  { title: "확정 방송일정", slots: busySlots.filter((s) => isConfirmed(s.status)), color: "#374151" },
                  { title: "승인 대기 중", slots: busySlots.filter((s) => !isConfirmed(s.status)), color: "#c2410c" },
                ].filter((g, i) => i === 0 || g.slots.length > 0).map((g, i) => (
                  <div key={g.title} style={{ marginTop: i ? 8 : 0, color: g.color }}>
                    <b>{g.title}{sForm.scheduled_at && " (선택한 날짜)"}</b>
                    {g.slots.length === 0 ? <div style={{ color: "#6b7280" }}>없습니다</div> : (
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, max-content) 1fr", columnGap: 10, rowGap: 4, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>
                        {g.slots.map((s) => {
                          const p = slotParts(s);
                          return (
                            <Fragment key={s.id}>
                              <span style={{ textAlign: "right" }}>{p.date}</span>
                              <span>{p.weekday}</span>
                              <span>{p.time}</span>
                              <span style={{ fontWeight: 700 }}>{p.length}</span>
                              <span style={{ minWidth: 0, wordBreak: "keep-all" }}>{s.crew_label}</span>
                            </Fragment>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p role="status" style={{ margin: 0, fontSize: "0.85rem", fontWeight: 600, color: "#dc2626" }}>{taken ? `${slotText(taken)}은 이미 예약된 시간입니다. 다른 시간을 선택해주세요.` : ""}</p>
            </div>
            <label style={field}>
              브랜드 (필수)
              <select style={input} value={sForm.vendor_id} onChange={setS("vendor_id")} required>
                <option value="">브랜드를 선택해주세요</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend style={{ ...field, marginBottom: 6 }}>방송 장소</legend>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {LOCATIONS.map((v) => {
                  const on = sForm.location_type === v;
                  return (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setSForm((f) => ({ ...f, location_type: v }))}
                      style={{ padding: "0.7rem 0.5rem", borderRadius: 12, fontSize: "0.92rem", border: on ? "2px solid #db2777" : "1px solid #d1d5db", background: on ? "#fdf2f8" : "#fff", color: on ? "#be185d" : "#374151", fontWeight: on ? 700 : 500 }}
                    >
                      {v === "onsite" ? "기타 (직접 입력)" : locationNames[v]}
                    </button>
                  );
                })}
              </div>
              {sForm.location_type === "onsite" && (
                <input style={{ ...input, marginTop: 8 }} value={sForm.location_detail} onChange={setS("location_detail")} maxLength={200} placeholder="장소를 입력해주세요 (예: 소고 성수 매장)" aria-label="기타 장소" />
              )}
            </fieldset>
            <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
              <legend style={{ ...field, marginBottom: 6 }}>송출 채널 (여러 개 선택 가능)</legend>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {[...CREW_PLATFORMS, ...sForm.platforms.filter((p) => !CREW_PLATFORMS.includes(p))].map((p) => {
                  const auto = p === "modelbeauty" && sForm.platforms.includes("youtube"); // 유튜브를 고르면 앱 라이브는 자동
                  const on = auto || sForm.platforms.includes(p);
                  const locked = schedule !== "new" && schedule.channels.some((c) => c.platform === p && c.live_stream_id); // 관리자가 연결한 앱 라이브 — 크루는 못 뺌
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={on}
                      disabled={locked || auto}
                      onClick={() => setSForm((f) => ({ ...f, platforms: on ? f.platforms.filter((x) => x !== p) : [...f.platforms, p] }))}
                      style={{ padding: "0.55rem 0.8rem", borderRadius: 999, fontSize: "0.9rem", border: on ? "2px solid #db2777" : "1px solid #d1d5db", background: on ? "#fdf2f8" : "#fff", color: on ? "#be185d" : "#374151", fontWeight: on ? 700 : 400 }}
                    >
                      {PLATFORM_LABEL[p] ?? p}{auto && " (자동)"}
                    </button>
                  );
                })}
              </div>
              <p style={{ margin: "6px 0 0", fontSize: "0.78rem", color: "#6b7280" }}>유튜브만 고르면 앱 라이브도 자동으로 만들어집니다. 방송을 시작하면 아임모델 유튜브 채널의 영상을 찾아 연결합니다.</p>
            </fieldset>
            {sForm.platforms.includes("modelbeauty") && (
              <div style={field}>
                <span>앱 라이브 커버 사진 (선택)</span>
                {sForm.cover_image_url && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={sForm.cover_image_url} alt="선택한 커버 사진" style={{ width: 90, height: 120, objectFit: "cover", borderRadius: 10 }} />
                    <button type="button" onClick={() => setSForm((f) => ({ ...f, cover_image_url: "" }))} style={{ border: "1px solid #d1d5db", borderRadius: 8, background: "#fff", color: "#374151", padding: "0.4rem 0.7rem" }}>사진 빼기</button>
                  </div>
                )}
                <label style={{ position: "relative", padding: "0.75rem", borderRadius: 12, border: "1px dashed #9ca3af", textAlign: "center", fontSize: "0.92rem", color: "#374151", cursor: "pointer" }}>
                  {saving ? "올리는 중..." : sForm.cover_image_url ? "📷 다른 사진으로 바꾸기" : "📷 사진 고르기"}
                  <input id="cover" type="file" accept="image/jpeg,image/png,image/webp" disabled={saving} onChange={(e) => { uploadCover(e.target.files?.[0]); e.target.value = ""; }} style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} />
                </label>
                <span style={{ fontWeight: 400, fontSize: "0.75rem", color: "#6b7280" }}>승인되면 앱 라이브가 자동으로 만들어지고 주문서 링크도 연결됩니다.</span>
              </div>
            )}
            <label style={field}>
              방송 링크 (선택)
              <input style={input} value={sForm.url} onChange={setS("url")} placeholder="https:// (나중에 넣어도 됩니다)" inputMode="url" />
              {sForm.platforms.includes("youtube") && <span style={{ fontWeight: 400, fontSize: "0.75rem", color: "#6b7280" }}>{YOUTUBE_HINT}</span>}
            </label>
            <label style={field}>
              메모
              <textarea style={{ ...input, minHeight: 70 }} value={sForm.memo} onChange={setS("memo")} maxLength={2000} />
            </label>

            {schedule !== "new" && schedule.status === "scheduled" && needsApproval && <p style={{ margin: 0, fontSize: "0.82rem", color: "#c2410c" }}>확정된 방송의 시간을 바꾸거나 앱 라이브를 추가하면 관리자 승인을 다시 받아야 합니다.</p>}
            <button onClick={() => submitSchedule()} disabled={saving || (!!taken && needsApproval)} style={{ padding: "0.9rem", borderRadius: 12, border: 0, opacity: taken && needsApproval ? 0.5 : 1, background: "#db2777", color: "#fff", fontWeight: 700, fontSize: "1.05rem" }}>
              {saving ? "저장 중..." : needsApproval ? "승인 신청" : "수정 저장"}
            </button>
            {schedule !== "new" && (
              <button onClick={() => submitSchedule(true)} disabled={saving} style={{ padding: "0.75rem", borderRadius: 12, border: "1px solid #fca5a5", background: "#fff", color: "#dc2626", fontWeight: 600, fontSize: "0.95rem" }}>
                이 방송 취소하기
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
