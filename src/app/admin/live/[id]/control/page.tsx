"use client";

// ============================================================
// /admin/live/[id]/control — 라이브 방송 제어실 (Admin Only)
// ============================================================

import { useState, useEffect, useCallback, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import MultiImageUploader from "@/components/admin/MultiImageUploader";

interface Product {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  salePrice: number | null;
  images: { url: string }[];
  isActive: boolean;
  stockQuantity?: number;
  soldCount?: number;
  isLiveDeal?: boolean;
  dealEndsAt?: string | null;
}

interface LiveStream {
  id: string;
  title: string;
  description: string | null;
  streamerName: string;
  status: "upcoming" | "live" | "ended";
  coverImageUrl: string | null;
  streamUrl: string | null;
  replayUrl: string | null;
  orderFormUrl?: string | null;
  ingestEndpoint: string | null;
  streamKey: string | null;
  activeProductId: string | null;
  pinnedMessage: string | null;
  viewerCount: number;
  subscriberCount?: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  scheduledAt: string | null;
  products: Product[];
}

interface ChatMessage {
  id: string;
  nickname: string;
  message: string;
  createdAt: string;
}

interface GameWinner {
  nickname: string;
  couponIssueStatus: "not_applicable" | "pending" | "issued" | "failed";
}

interface GameRound {
  id: string;
  status: "active" | "ended" | "cancelled";
  minValue: number;
  maxValue: number;
  prizeLabel: string;
  winnerCount: number;
  currentWinners: number;
  winners: GameWinner[];
  entryCount: number;
  createdAt: string;
  endedAt: string | null;
}

interface KeywordEvent {
  id: string;
  status: "active" | "ended" | "cancelled";
  prizeLabel: string;
  winnerCount: number;
  currentWinners: number;
  winners: GameWinner[];
  entryCount: number;
  createdAt: string;
  endedAt: string | null;
}

interface CouponTemplate {
  id: string;
  name: string;
  discountType: string;
  discountValue: number;
}

export default function AdminLiveControlPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: streamId } = use(params);
  const router = useRouter();
  const [stream, setStream] = useState<LiveStream | null>(null);
  const [chats, setChats] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  
  // 제어 상태 폼
  const [replayUrl, setReplayUrl] = useState("");
  const [orderFormUrl, setOrderFormUrl] = useState("");
  const [adminMessage, setAdminMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // 채팅 핀 공지
  const [pinnedInput, setPinnedInput] = useState("");
  const [pinnedSaving, setPinnedSaving] = useState(false);

  // 라이브 특가 토글 처리중인 상품 id
  const [dealUpdating, setDealUpdating] = useState<string | null>(null);

  // 미니게임 (숫자 맞추기)
  const [gameRound, setGameRound] = useState<GameRound | null>(null);
  const [couponTemplates, setCouponTemplates] = useState<CouponTemplate[]>([]);
  const [couponTemplatesLoading, setCouponTemplatesLoading] = useState(false);
  const [gameMin, setGameMin] = useState("1");
  const [gameMax, setGameMax] = useState("50");
  const [gameAnswer, setGameAnswer] = useState("");
  const [gameWinnerCount, setGameWinnerCount] = useState("1");
  const [gamePrizeLabel, setGamePrizeLabel] = useState("");
  const [gameCouponTemplateId, setGameCouponTemplateId] = useState("");
  const [gameSubmitting, setGameSubmitting] = useState(false);

  // 미니게임 (선착순 댓글 이벤트)
  const [keywordEvent, setKeywordEvent] = useState<KeywordEvent | null>(null);
  const [keywordInput, setKeywordInput] = useState("");
  const [keywordWinnerCount, setKeywordWinnerCount] = useState("1");
  const [keywordPrizeLabel, setKeywordPrizeLabel] = useState("");
  const [keywordCouponTemplateId, setKeywordCouponTemplateId] = useState("");
  const [keywordSubmitting, setKeywordSubmitting] = useState(false);

  // 5분 전 경고 배너 상태
  const [showAlertBanner, setShowAlertBanner] = useState(false);
  const [minsLeft, setMinsLeft] = useState<number | null>(null);

  // ── 데이터 로드 ──────────────────────────────────────────
  const fetchStreamData = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}`);
      const { data, success } = await res.json();
      if (success && data) {
        setStream(data);
        setReplayUrl(data.replayUrl ?? "");
        setOrderFormUrl(data.orderFormUrl ?? "");
        setPinnedInput(data.pinnedMessage ?? "");
      } else {
        alert("방송 정보를 불러오지 못했습니다.");
        router.push("/admin/live");
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [streamId, router]);

  const fetchChats = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}/chat`);
      const { data, success } = await res.json();
      if (success) {
        setChats(data ?? []);
      }
    } catch (e) {
      console.error(e);
    }
  }, [streamId]);

  const fetchGameRound = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}/game`);
      const { data, success } = await res.json();
      if (success) setGameRound(data);
    } catch (e) {
      console.error(e);
    }
  }, [streamId]);

  const fetchKeywordEvent = useCallback(async () => {
    try {
      const res = await fetch(`/api/live/${streamId}/keyword-event`);
      const { data, success } = await res.json();
      if (success) setKeywordEvent(data);
    } catch (e) {
      console.error(e);
    }
  }, [streamId]);

  const fetchCouponTemplates = useCallback(async () => {
    setCouponTemplatesLoading(true);
    try {
      const res = await fetch("/api/admin/coupons/templates");
      const data = await res.json();
      setCouponTemplates(data.templates ?? []);
    } catch (e) {
      console.error(e);
    } finally {
      setCouponTemplatesLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStreamData();
    fetchChats();
    fetchGameRound();
    fetchKeywordEvent();
    fetchCouponTemplates();
  }, [fetchStreamData, fetchChats, fetchGameRound, fetchKeywordEvent, fetchCouponTemplates]);

  // ── 5분 전 커운트다운 타이머 및 웹 알림 유도 ─────────────────
  useEffect(() => {
    if (!stream?.scheduledAt || stream.status !== "upcoming") return;

    // 브라우저 알림 권한 요청
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      Notification.requestPermission();
    }

    let notificationSent = false;

    const interval = setInterval(() => {
      const now = Date.now();
      const scheduledTime = new Date(stream.scheduledAt!).getTime();
      const diffMs = scheduledTime - now;
      const diffMins = diffMs / 1000 / 60;

      // 방송이 시작되었거나 예정 시각이 지났으면 타이머 중지
      if (diffMins <= 0) {
        setShowAlertBanner(false);
        setMinsLeft(null);
        clearInterval(interval);
        return;
      }

      setMinsLeft(Math.floor(diffMins));

      if (diffMins <= 5) {
        setShowAlertBanner(true);

        // 브라우저 웹 푸시 알림 (한 번만 전송)
        if (!notificationSent && typeof Notification !== "undefined" && Notification.permission === "granted") {
          notificationSent = true;
          new Notification("방송 시작 5분 전! 프리즘 라이브 대기해 주세요", {
            body: `[${stream.title}] 지금 PRISM Live Studio 앱을 켜고 송출 URL과 키를 설정해 주세요.`,
            icon: "/favicon.ico",
            tag: `live-alert-${stream.id}`,
          });
          // 알림음 재생
          try {
            const ctx = new AudioContext();
            const oscillator = ctx.createOscillator();
            const gain = ctx.createGain();
            oscillator.connect(gain);
            gain.connect(ctx.destination);
            oscillator.frequency.value = 880;
            oscillator.type = "sine";
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8);
            oscillator.start(ctx.currentTime);
            oscillator.stop(ctx.currentTime + 0.8);
          } catch {/* AudioContext not available */}
        }
      } else {
        setShowAlertBanner(false);
      }
    }, 10000); // 10초마다 체크

    return () => clearInterval(interval);
  }, [stream?.scheduledAt, stream?.status, stream?.id, stream?.title]);

  // ── 폴링 방식 실시간 연동 (Supabase Realtime이 커스텀 스키마 미지원으로 폴링으로 대체) ──
  useEffect(() => {
    if (!streamId) return;

    // 채팅 폴링: 5초마다 새 메시지 확인
    const chatTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/live/${streamId}/chat`);
        const { data, success } = await res.json();
        if (success && data) {
          setChats(data);
        }
      } catch (e) {
        console.error("[ChatPoll]", e);
      }
    }, 5000);

    // 방송 상태 + 시청자 수 폴링: 10초마다 갱신
    const streamTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/live/${streamId}`);
        const { data, success } = await res.json();
        if (success && data) {
          setStream((prev) => {
            if (!prev) return data;
            return {
              ...prev,
              status: data.status,
              viewerCount: data.viewerCount,
              subscriberCount: data.subscriberCount,
              activeProductId: data.activeProductId,
              pinnedMessage: data.pinnedMessage,
              replayUrl: data.replayUrl,
              ingestEndpoint: data.ingestEndpoint,
              streamKey: data.streamKey,
              startedAt: data.startedAt,
              endedAt: data.endedAt,
              products: data.products ?? prev.products,
            };
          });
        }
        fetchGameRound();
        fetchKeywordEvent();
      } catch (e) {
        console.error("[StreamPoll]", e);
      }
    }, 10000);

    return () => {
      clearInterval(chatTimer);
      clearInterval(streamTimer);
    };
  }, [streamId]);

  // ── 방송 상태 변경 제어 ──────────────────────────────────
  const handleStatusChange = async (newStatus: "live" | "ended") => {
    // 실수로 종료하는 일을 막기 위해 시작 시각·진행 시간을 함께 보여준다 (live_streams엔 예정 종료시각 컬럼이 없음)
    const startedAt = stream?.startedAt ? new Date(stream.startedAt) : null;
    const elapsedMin = startedAt ? Math.round((Date.now() - startedAt.getTime()) / 60000) : null;
    const confirmMsg =
      newStatus === "live"
        ? "방송을 시작하시겠습니까? 시청자들에게 온에어로 표시됩니다."
        : `⚠️ 방송을 정말 종료하시겠습니까?\n\n` +
          (startedAt
            ? `시작: ${startedAt.toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" })} · 현재 ${elapsedMin}분째 방송 중\n\n`
            : "") +
          "종료하면 시청자 화면에서 바로 꺼지고 전시 상품이 해제됩니다.";

    if (!confirm(confirmMsg)) return;

    setSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: newStatus,
          replayUrl: newStatus === "ended" ? replayUrl || null : undefined,
        }),
      });

      const { success, error } = await res.json();
      if (success) {
        await fetchStreamData();
      } else {
        alert(error ?? "상태 변경 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── 전시 상품 변경 제어 ──────────────────────────────────
  const handleFeaturedProductChange = async (productId: string | null) => {
    try {
      const res = await fetch(`/api/live/${streamId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeProductId: productId,
        }),
      });

      const { success, error } = await res.json();
      if (!success) {
        alert(error ?? "상품 전시 실패");
      }
    } catch (e) {
      console.error(e);
      alert("오류가 발생했습니다.");
    }
  };

  // ── 채팅 핀 공지 저장/해제 ──────────────────────────────
  const handleSavePinnedMessage = async (value: string | null) => {
    setPinnedSaving(true);
    try {
      const res = await fetch(`/api/live/${streamId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinnedMessage: value }),
      });
      const { success, error } = await res.json();
      if (success) {
        setStream((prev) => (prev ? { ...prev, pinnedMessage: value } : prev));
        if (value === null) setPinnedInput("");
      } else {
        alert(error ?? "공지 저장 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setPinnedSaving(false);
    }
  };

  // ── 상품별 라이브 특가(타임세일) 토글 ────────────────────────
  const handleToggleDeal = async (productId: string, isLiveDeal: boolean, minutesFromNow?: number) => {
    setDealUpdating(productId);
    try {
      const dealEndsAt = isLiveDeal && minutesFromNow
        ? new Date(Date.now() + minutesFromNow * 60000).toISOString()
        : null;

      const res = await fetch(`/api/live/${streamId}/deal`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, isLiveDeal, dealEndsAt }),
      });
      const { success, error } = await res.json();
      if (success) {
        setStream((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            products: prev.products.map((p) =>
              p.id === productId ? { ...p, isLiveDeal, dealEndsAt } : p
            ),
          };
        });
      } else {
        alert(error ?? "라이브 특가 설정 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setDealUpdating(null);
    }
  };

  // ── 미니게임: 숫자 맞추기 라운드 시작 ────────────────────────
  const handleStartGame = async (e: React.FormEvent) => {
    e.preventDefault();
    const min = parseInt(gameMin, 10);
    const max = parseInt(gameMax, 10);
    const answer = parseInt(gameAnswer, 10);

    if (Number.isNaN(min) || Number.isNaN(max) || Number.isNaN(answer)) {
      alert("범위와 정답을 숫자로 입력해 주세요.");
      return;
    }
    if (min >= max || answer < min || answer > max) {
      alert("정답은 범위 안의 숫자여야 합니다.");
      return;
    }
    if (!gamePrizeLabel.trim()) {
      alert("경품 설명을 입력해 주세요. (예: 배송비 무료 쿠폰)");
      return;
    }
    const winnerCount = parseInt(gameWinnerCount, 10);
    if (Number.isNaN(winnerCount) || winnerCount < 1) {
      alert("우승 인원수는 1명 이상이어야 합니다.");
      return;
    }
    if (!confirm(`${min}~${max} 중 정답 [${answer}]로 게임을 시작할까요? 선착순 ${winnerCount}명 우승 · 시청자 화면에 즉시 참여창이 뜹니다.`)) return;

    setGameSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/game`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minValue: min,
          maxValue: max,
          answer,
          prizeLabel: gamePrizeLabel.trim(),
          couponTemplateId: gameCouponTemplateId || null,
          winnerCount,
        }),
      });
      const { success, error } = await res.json();
      if (success) {
        setGameAnswer("");
        await fetchGameRound();
      } else {
        alert(error ?? "게임 시작 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setGameSubmitting(false);
    }
  };

  const handleCancelGame = async () => {
    if (!gameRound || !confirm("진행 중인 게임을 취소할까요?")) return;
    setGameSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/game`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roundId: gameRound.id }),
      });
      const { success, error } = await res.json();
      if (success) {
        await fetchGameRound();
      } else {
        alert(error ?? "게임 취소 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setGameSubmitting(false);
    }
  };

  // ── 미니게임: 선착순 댓글(키워드) 이벤트 시작 ──────────────────
  const handleStartKeywordEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKeyword = keywordInput.trim();
    if (!cleanKeyword) {
      alert("정답 키워드를 입력해 주세요.");
      return;
    }
    if (!keywordPrizeLabel.trim()) {
      alert("경품 설명을 입력해 주세요. (예: 배송비 무료 쿠폰)");
      return;
    }
    const winnerCount = parseInt(keywordWinnerCount, 10);
    if (Number.isNaN(winnerCount) || winnerCount < 1) {
      alert("우승 인원수는 1명 이상이어야 합니다.");
      return;
    }
    if (!confirm(`정답 키워드 [${cleanKeyword}]로 이벤트를 시작할까요? 선착순 ${winnerCount}명 우승 · 방송에서 직접 키워드를 안내해 주세요.`)) return;

    setKeywordSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/keyword-event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          keyword: cleanKeyword,
          prizeLabel: keywordPrizeLabel.trim(),
          couponTemplateId: keywordCouponTemplateId || null,
          winnerCount,
        }),
      });
      const { success, error } = await res.json();
      if (success) {
        setKeywordInput("");
        await fetchKeywordEvent();
      } else {
        alert(error ?? "이벤트 시작 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setKeywordSubmitting(false);
    }
  };

  const handleCancelKeywordEvent = async () => {
    if (!keywordEvent || !confirm("진행 중인 이벤트를 취소할까요?")) return;
    setKeywordSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/keyword-event`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: keywordEvent.id }),
      });
      const { success, error } = await res.json();
      if (success) {
        await fetchKeywordEvent();
      } else {
        alert(error ?? "이벤트 취소 실패");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 오류가 발생했습니다.");
    } finally {
      setKeywordSubmitting(false);
    }
  };

  // ── 커버 이미지(썸네일) 교체: 업로드 즉시 저장 ────────────────
  const handleChangeCover = async (url: string) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coverImageUrl: url || null }),
      });
      const { success, error } = await res.json();
      if (success) {
        setStream((prev) => (prev ? { ...prev, coverImageUrl: url || null } : prev));
      } else {
        alert(error ?? "썸네일 저장 실패");
      }
    } catch (e) {
      console.error(e);
      alert("오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── 주문서(구글폼) 링크 저장 ─────────────────────────────
  const handleSaveOrderFormUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderFormUrl: orderFormUrl.trim() || null }),
      });
      const { success, error } = await res.json();
      if (success) {
        alert(orderFormUrl.trim() ? "주문서 링크가 저장되었습니다." : "주문서 버튼이 숨겨졌습니다.");
        await fetchStreamData();
      } else {
        alert(error ?? "저장 실패");
      }
    } catch (e) {
      console.error(e);
      alert("오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── 녹화본 URL 수동 등록/업데이트 ────────────────────────
  const handleSaveReplayUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch(`/api/live/${streamId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replayUrl: replayUrl || null,
          status: stream?.status, // 현재 상태 유지
        }),
      });

      const { success, error } = await res.json();
      if (success) {
        alert("다시보기 영상 정보가 저장 및 연결되었습니다.");
        await fetchStreamData();
      } else {
        alert(error ?? "저장 실패");
      }
    } catch (e) {
      console.error(e);
      alert("오류가 발생했습니다.");
    } finally {
      setSubmitting(false);
    }
  };

  // ── 어드민 실시간 답변 채팅 전송 ────────────────────────────
  const handleSendAdminChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminMessage.trim()) return;

    const chatContent = adminMessage.trim();
    setAdminMessage("");

    try {
      const res = await fetch(`/api/live/${streamId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: chatContent }),
      });
      const { success, error } = await res.json();
      if (!success) {
        alert(error ?? "채팅 전송에 실패했습니다.");
      }
    } catch (e) {
      console.error(e);
      alert("채팅 전송 중 오류가 발생했습니다.");
    }
  };

  if (loading) {
    return <div style={{ padding: "3rem", textAlign: "center", color: "#9ca3af" }}>로딩 중...</div>;
  }

  if (!stream) return null;

  return (
    <>
      {/* 하엸 개시 5분 전 주의 배너 */}
      {showAlertBanner && stream.status === "upcoming" && (
        <div className="control-alert-banner">
          <span className="control-alert-icon">🚨</span>
          <div className="control-alert-text">
            <strong>방송 시작 {minsLeft}분 전입니다!</strong>
            {" "}지금 바로 <strong>PRISM Live Studio 앱</strong>을 켜고 아래의 스트림 URL과 키를 입력한 연결 후 송출 대기 화면으로 전환해 주세요.
          </div>
          <button onClick={() => setShowAlertBanner(false)} className="control-alert-close">✕</button>
        </div>
      )}

      <div className="admin-section-header">
        <div>
          <h1 className="admin-section-title">🎙️ 라이브 방송 제어실</h1>
          <p style={{ color: "#6b7280", fontSize: "0.875rem", marginTop: "4px" }}>
            {stream.title} ({stream.streamerName})
            {typeof stream.subscriberCount === "number" && stream.subscriberCount > 0 && (
              <span style={{ marginLeft: "0.75rem", color: "#db2777", fontWeight: 700 }}>
                🔔 알림 신청 {stream.subscriberCount}명
              </span>
            )}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <button
            onClick={() => {
              const publicUrl = `${window.location.origin}/live/${streamId}`;
              navigator.clipboard.writeText(publicUrl);
              alert("시청자 방송 초대 링크가 클립보드에 복사되었습니다!\n" + publicUrl);
            }}
            className="admin-btn admin-btn-primary"
            style={{
              background: "linear-gradient(135deg, #ec4899 0%, #db2777 100%)",
              color: "#fff",
              border: "none",
              fontWeight: 700,
            }}
          >
            🔗 초대 링크 복사
          </button>
          <Link href="/admin/live" className="admin-btn admin-btn-secondary">
            ← 목록으로
          </Link>
        </div>
      </div>

      <div className="control-layout">
        {/* 왼쪽: 송출 및 영상 상태 제어 */}
        <div className="control-left">
          <div className="admin-card control-card">
            <h2 className="admin-card-title">📡 방송 송출 상태</h2>
            <div style={{ margin: "1rem 0", display: "flex", alignItems: "center", gap: "1rem" }}>
              <div style={{ fontSize: "1rem", fontWeight: 700 }}>
                현재 상태:
              </div>
              {stream.status === "live" && (
                <span className="live-pulse">🔴 실시간 송출 중</span>
              )}
              {stream.status === "upcoming" && (
                <span className="upcoming-badge-styled">⏳ 방송 대기 중</span>
              )}
              {stream.status === "ended" && (
                <span className="ended-badge-styled">🎬 방송 종료됨</span>
              )}
            </div>

            <div style={{ display: "flex", gap: "1rem", marginTop: "1.5rem" }}>
              {stream.status === "upcoming" && (
                <button
                  onClick={() => handleStatusChange("live")}
                  disabled={submitting}
                  className="admin-btn admin-btn-primary"
                  style={{
                    background: "#e11d48",
                    borderColor: "#e11d48",
                    padding: "1rem 2rem",
                    fontSize: "1rem",
                    fontWeight: 700,
                  }}
                >
                  🚀 방송 송출 시작
                </button>
              )}

              {stream.status === "live" && (
                <button
                  onClick={() => handleStatusChange("ended")}
                  disabled={submitting}
                  className="admin-btn"
                  style={{
                    background: "#374151",
                    color: "#fff",
                    border: "none",
                    padding: "1rem 2rem",
                    fontSize: "1rem",
                    fontWeight: 700,
                  }}
                >
                  ⏹️ 방송 송출 종료
                </button>
              )}
            </div>
          </div>

          {/* 송출 정보 카드 (AWS IVS 정보가 있을 때 노출) */}
          {stream.ingestEndpoint && stream.streamKey && (
            <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
              <h2 className="admin-card-title">🔑 실시간 송출 설정 정보 (PRISM/OBS 입력용)</h2>
              <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
                스마트폰의 <strong>PRISM Live Studio</strong> 앱 또는 PC의 <strong>OBS Studio</strong> 설정에서 아래의 주소와 스트림 키를 각각 입력하신 후 송출을 시작해 주세요.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                <div className="admin-field">
                  <label className="admin-label" style={{ fontWeight: 700 }}>스트림 URL (RTMP 주소)</label>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <input
                      className="admin-input"
                      readOnly
                      value={stream.ingestEndpoint}
                      style={{ background: "#f3f4f6", cursor: "text" }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(stream.ingestEndpoint || "");
                        alert("스트림 URL이 클립보드에 복사되었습니다.");
                      }}
                      className="admin-btn admin-btn-secondary"
                      style={{ flexShrink: 0 }}
                    >
                      복사
                    </button>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "4px" }}>
                    ✅ <strong>프리즘 앱 바로 사용 가능:</strong> 위 주소를 그대로 복사하여 PRISM Live의 「서버 주소」에 붙여넣기 하세요. (<code>rtmp://</code> 형식으로 제공됩니다)
                  </p>
                </div>
                <div className="admin-field">
                  <label className="admin-label" style={{ fontWeight: 700 }}>스트림 키 (Stream Key)</label>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <input
                      type="password"
                      className="admin-input"
                      readOnly
                      value={stream.streamKey}
                      style={{ background: "#f3f4f6", cursor: "text" }}
                      id="stream-key-input"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const input = document.getElementById("stream-key-input") as HTMLInputElement;
                        if (input) {
                          input.type = input.type === "password" ? "text" : "password";
                        }
                      }}
                      className="admin-btn admin-btn-secondary"
                      style={{ flexShrink: 0 }}
                    >
                      보기
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(stream.streamKey || "");
                        alert("스트림 키가 클립보드에 복사되었습니다.");
                      }}
                      className="admin-btn admin-btn-secondary"
                      style={{ flexShrink: 0 }}
                    >
                      복사
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 커버 이미지(썸네일) 카드 */}
          <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">🖼️ 커버 이미지 (썸네일)</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              새로 올리면 바로 교체·저장됩니다. 권장 16:9 (홈 메인은 4:5로 잘리니 인물은 가운데에).
            </p>
            {/* 한 장만 — 새로 올리면 마지막 이미지로 교체 */}
            <MultiImageUploader
              images={stream.coverImageUrl ? [{ url: stream.coverImageUrl, alt: "" }] : []}
              onChange={(imgs) => handleChangeCover(imgs.at(-1)?.url ?? "")}
              hint="PC에서 사진 1장 선택 (jpg/png/webp/gif, 5MB 이하). 다시 올리면 교체됩니다."
            />
          </div>

          {/* 주문서 링크 카드 */}
          <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">📝 주문서 링크 (구글폼 등)</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              입력하면 시청 화면 상단에 [주문서 작성] 버튼이 나옵니다. 비우고 저장하면 버튼이 사라집니다.
            </p>
            <form onSubmit={handleSaveOrderFormUrl} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <input
                className="admin-input"
                type="url"
                value={orderFormUrl}
                onChange={(e) => setOrderFormUrl(e.target.value)}
                placeholder="https://docs.google.com/forms/..."
              />
              <button
                type="submit"
                disabled={submitting}
                className="admin-btn admin-btn-primary"
                style={{ alignSelf: "flex-end" }}
              >
                주문서 링크 저장
              </button>
            </form>
          </div>

          {/* 다시보기 주소 관리 카드 */}
          <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">🎬 녹화본 다시보기 영상 연결</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              방송 종료 후 시청할 수 있는 다시보기 파일 URL(비메오, 유튜브, 스토리지 등)을 등록합니다.
              저장 시 연결 상품의 상세페이지에 다시보기 영상이 자동 게시됩니다.
            </p>
            <form onSubmit={handleSaveReplayUrl} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <input
                className="admin-input"
                value={replayUrl}
                onChange={(e) => setReplayUrl(e.target.value)}
                placeholder="https://vimeo.com/..."
              />
              <button
                type="submit"
                disabled={submitting}
                className="admin-btn admin-btn-primary"
                style={{ alignSelf: "flex-end" }}
              >
                저장 및 자동 연결 적용
              </button>
            </form>
          </div>

          {/* PRISM Live 퀴 가이드 카드 */}
          <div className="admin-card control-card prism-guide-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">📱 PRISM Live 연동 5단계 퀴 가이드</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              방송 시작 <strong>5분 전</strong>에 아래 절차를 완료하고 송출 대기 상태를 유지하세요.
            </p>
            <ol className="prism-guide-steps">
              <li><span className="guide-step-num">1</span><span>스마트폰에서 <strong>PRISM Live Studio</strong> 앱을 실행합니다.</span></li>
              <li><span className="guide-step-num">2</span><span>오른쪽 위 ⚙️ 설정 → <strong>송출 설정</strong> → <strong>RTMP/Custom</strong> 선택</span></li>
              <li><span className="guide-step-num">3</span><span>위의 「스트림 URL」을 복사하여 「서버 주소」에 입력 (이미 <code>rtmp://</code> 형식으로 제공되므로 수정 불필요)</span></li>
              <li><span className="guide-step-num">4</span><span>위의 「스트림 키」를 복사하여 「스트림 키」에 입력</span></li>
              <li><span className="guide-step-num">5</span><span>「방송 시작」 터치 후 온에어 주화면을 확인, 위의 <strong>송출 시작</strong> 클릭</span></li>
            </ol>
          </div>
        </div>

        {/* 가운데: 소개 상품 실시간 변경 */}
        <div className="control-middle">
          <div className="admin-card control-card">
            <h2 className="admin-card-title">🛍️ 전시 및 소개 상품 스위칭</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              선택한 상품이 시청자들 화면에 하단 배너 팝업으로 즉시 표시됩니다.
            </p>
            
            <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "1rem" }}>
              <button
                onClick={() => handleFeaturedProductChange(null)}
                disabled={!stream.activeProductId}
                className="admin-btn admin-btn-secondary admin-btn-sm"
              >
                ✕ 화면 노출 해제
              </button>
            </div>

            <div className="control-product-list">
              {stream.products.length === 0 ? (
                <div style={{ padding: "2rem", textAlign: "center", color: "#9ca3af", fontSize: "0.875rem" }}>
                  방송에 연결된 상품이 없습니다.
                </div>
              ) : (
                stream.products.map((p) => {
                  const isFeatured = stream.activeProductId === p.id;
                  const dealActive = !!p.isLiveDeal && (!p.dealEndsAt || new Date(p.dealEndsAt).getTime() > Date.now());
                  return (
                    <div
                      key={p.id}
                      className={`control-product-card${isFeatured ? " featured" : ""}`}
                      style={{ flexDirection: "column", alignItems: "stretch", gap: "0.625rem" }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          <div style={{ fontWeight: 600 }}>{p.name}</div>
                          <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
                            정가: {p.basePrice.toLocaleString()}원
                            {typeof p.stockQuantity === "number" && (
                              <span style={{ marginLeft: "0.5rem" }}>· 재고 {p.stockQuantity}개</span>
                            )}
                            {typeof p.soldCount === "number" && p.soldCount > 0 && (
                              <span style={{ marginLeft: "0.5rem", color: "#db2777" }}>· 이 방송 판매 {p.soldCount}개</span>
                            )}
                          </div>
                        </div>
                        <div>
                          {isFeatured ? (
                            <span className="live-badge-styled">🖥️ 노출 중</span>
                          ) : (
                            <button
                              onClick={() => handleFeaturedProductChange(p.id)}
                              disabled={stream.status !== "live"}
                              className="admin-btn admin-btn-primary admin-btn-sm"
                            >
                              화면 노출
                            </button>
                          )}
                        </div>
                      </div>

                      {/* 라이브 특가(타임세일) 표시 제어 */}
                      <div style={{ display: "flex", alignItems: "center", gap: "0.375rem", borderTop: "1px dashed #e5e7eb", paddingTop: "0.625rem" }}>
                        {dealActive ? (
                          <>
                            <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "#d97706" }}>
                              ⚡ 라이브특가 표시 중{p.dealEndsAt ? ` (${new Date(p.dealEndsAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}까지)` : ""}
                            </span>
                            <button
                              onClick={() => handleToggleDeal(p.id, false)}
                              disabled={dealUpdating === p.id}
                              className="admin-btn admin-btn-secondary admin-btn-sm"
                              style={{ marginLeft: "auto" }}
                            >
                              해제
                            </button>
                          </>
                        ) : (
                          <>
                            <span style={{ fontSize: "0.75rem", color: "#9ca3af" }}>라이브특가:</span>
                            <button
                              onClick={() => handleToggleDeal(p.id, true, 10)}
                              disabled={dealUpdating === p.id}
                              className="admin-btn admin-btn-secondary admin-btn-sm"
                            >
                              10분
                            </button>
                            <button
                              onClick={() => handleToggleDeal(p.id, true, 30)}
                              disabled={dealUpdating === p.id}
                              className="admin-btn admin-btn-secondary admin-btn-sm"
                            >
                              30분
                            </button>
                            <button
                              onClick={() => handleToggleDeal(p.id, true)}
                              disabled={dealUpdating === p.id}
                              className="admin-btn admin-btn-secondary admin-btn-sm"
                            >
                              방송 끝까지
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 미니게임: 숫자 맞추기 */}
          <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">🎮 미니게임 — 숫자 맞추기</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              범위 안에서 정답을 정하고 시작하면 시청자 화면에 즉시 참여창이 뜹니다. 지정한 우승 인원수만큼 선착순으로 자동 우승 처리됩니다.
            </p>

            {gameRound && gameRound.status === "active" ? (
              <div style={{ background: "#fdf2f8", border: "1px solid #fbcfe8", borderRadius: "10px", padding: "1rem" }}>
                <div style={{ fontWeight: 700, marginBottom: "0.375rem" }}>
                  진행 중: {gameRound.minValue}~{gameRound.maxValue} 사이 숫자 · 경품: {gameRound.prizeLabel}
                </div>
                <div style={{ fontSize: "0.8125rem", color: "#6b7280", marginBottom: "0.375rem" }}>
                  참여자 {gameRound.entryCount}명 · 우승 {gameRound.currentWinners}/{gameRound.winnerCount}명
                </div>
                {gameRound.winners.length > 0 && (
                  <div style={{ fontSize: "0.8125rem", marginBottom: "0.75rem" }}>
                    {gameRound.winners.map((w, i) => (
                      <div key={i}>
                        🏆 {w.nickname}
                        {w.couponIssueStatus === "issued" && <span style={{ color: "#059669", marginLeft: "0.375rem" }}>✓ 쿠폰 발급 완료</span>}
                        {w.couponIssueStatus === "failed" && <span style={{ color: "#dc2626", marginLeft: "0.375rem" }}>⚠ 발급 실패 — 수동 발급 필요</span>}
                      </div>
                    ))}
                  </div>
                )}
                <button
                  onClick={handleCancelGame}
                  disabled={gameSubmitting}
                  className="admin-btn admin-btn-secondary admin-btn-sm"
                >
                  게임 취소
                </button>
              </div>
            ) : (
              <>
                {gameRound && gameRound.status === "ended" && (
                  <div style={{
                    background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "10px",
                    padding: "0.75rem 1rem", marginBottom: "1rem", fontSize: "0.8125rem",
                  }}>
                    <div style={{ marginBottom: "0.375rem" }}>
                      🏆 지난 라운드 우승 ({gameRound.currentWinners}/{gameRound.winnerCount}명) · 경품: {gameRound.prizeLabel}
                    </div>
                    {gameRound.winners.map((w, i) => (
                      <div key={i}>
                        <strong>{w.nickname}</strong>
                        {w.couponIssueStatus === "issued" && <span style={{ color: "#059669", marginLeft: "0.5rem" }}>✓ 쿠폰 자동 발급 완료</span>}
                        {w.couponIssueStatus === "failed" && <span style={{ color: "#dc2626", marginLeft: "0.5rem" }}>⚠ 쿠폰 발급 실패 — 수동 발급 필요</span>}
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleStartGame} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                    <input className="admin-input" type="number" value={gameMin} onChange={(e) => setGameMin(e.target.value)} placeholder="최소값" style={{ flex: 1, minWidth: 0 }} />
                    <span>~</span>
                    <input className="admin-input" type="number" value={gameMax} onChange={(e) => setGameMax(e.target.value)} placeholder="최대값" style={{ flex: 1, minWidth: 0 }} />
                    <input className="admin-input" type="number" value={gameAnswer} onChange={(e) => setGameAnswer(e.target.value)} placeholder="정답 숫자" style={{ flex: 1.2, minWidth: 0 }} />
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", whiteSpace: "nowrap" }}>
                    <label style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#374151" }}>우승 인원</label>
                    <input className="admin-input" type="number" min={1} value={gameWinnerCount} onChange={(e) => setGameWinnerCount(e.target.value)} placeholder="1" style={{ width: "70px", textAlign: "center" }} />
                    <span style={{ fontSize: "0.8125rem", color: "#374151" }}>명</span>
                    <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#db2777", background: "#fdf2f8", padding: "2px 8px", borderRadius: "999px" }}>선착순 자동 우승</span>
                  </div>
                  <input
                    className="admin-input"
                    value={gamePrizeLabel}
                    onChange={(e) => setGamePrizeLabel(e.target.value)}
                    placeholder="경품 설명 (예: 배송비 무료 쿠폰, 20% 할인 쿠폰)"
                    maxLength={60}
                  />
                  <div>
                    <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "#6b7280", display: "block", marginBottom: "0.375rem" }}>
                      자동 발급할 쿠폰 (선택 — 아임모델 공화국 쿠폰 템플릿)
                    </label>
                    <select
                      className="admin-input"
                      value={gameCouponTemplateId}
                      onChange={(e) => setGameCouponTemplateId(e.target.value)}
                    >
                      <option value="">쿠폰 자동발급 안 함 (수동 처리)</option>
                      {couponTemplatesLoading ? (
                        <option disabled>불러오는 중...</option>
                      ) : (
                        couponTemplates.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))
                      )}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={gameSubmitting || stream.status !== "live"}
                    className="admin-btn admin-btn-primary"
                    style={{ alignSelf: "flex-end" }}
                  >
                    {stream.status !== "live" ? "방송 중에만 시작 가능" : "🎮 게임 시작"}
                  </button>
                </form>
              </>
            )}
          </div>

          {/* 미니게임: 선착순 댓글 이벤트 */}
          <div className="admin-card control-card" style={{ marginTop: "1.5rem" }}>
            <h2 className="admin-card-title">🎯 미니게임 — 선착순 댓글 이벤트</h2>
            <p style={{ fontSize: "0.8125rem", color: "#6b7280", margin: "0.5rem 0 1rem" }}>
              정답 키워드는 시청자 화면에 노출되지 않습니다. 방송에서 직접 키워드를 안내하면, 채팅에 그 키워드를 가장 먼저 입력한 인원수만큼 자동 우승 처리됩니다.
            </p>

            {keywordEvent && keywordEvent.status === "active" ? (
              <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "10px", padding: "1rem" }}>
                <div style={{ fontWeight: 700, marginBottom: "0.375rem" }}>
                  진행 중 · 경품: {keywordEvent.prizeLabel}
                </div>
                <div style={{ fontSize: "0.8125rem", color: "#6b7280", marginBottom: "0.375rem" }}>
                  참여자 {keywordEvent.entryCount}명 · 우승 {keywordEvent.currentWinners}/{keywordEvent.winnerCount}명
                </div>
                {keywordEvent.winners.length > 0 && (
                  <div style={{ fontSize: "0.8125rem", marginBottom: "0.75rem" }}>
                    {keywordEvent.winners.map((w, i) => (
                      <div key={i}>
                        🏆 {w.nickname}
                        {w.couponIssueStatus === "issued" && <span style={{ color: "#059669", marginLeft: "0.375rem" }}>✓ 쿠폰 발급 완료</span>}
                        {w.couponIssueStatus === "failed" && <span style={{ color: "#dc2626", marginLeft: "0.375rem" }}>⚠ 발급 실패 — 수동 발급 필요</span>}
                      </div>
                    ))}
                  </div>
                )}
                <button
                  onClick={handleCancelKeywordEvent}
                  disabled={keywordSubmitting}
                  className="admin-btn admin-btn-secondary admin-btn-sm"
                >
                  이벤트 취소
                </button>
              </div>
            ) : (
              <>
                {keywordEvent && keywordEvent.status === "ended" && (
                  <div style={{
                    background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "10px",
                    padding: "0.75rem 1rem", marginBottom: "1rem", fontSize: "0.8125rem",
                  }}>
                    <div style={{ marginBottom: "0.375rem" }}>
                      🏆 지난 이벤트 우승 ({keywordEvent.currentWinners}/{keywordEvent.winnerCount}명) · 경품: {keywordEvent.prizeLabel}
                    </div>
                    {keywordEvent.winners.map((w, i) => (
                      <div key={i}>
                        <strong>{w.nickname}</strong>
                        {w.couponIssueStatus === "issued" && <span style={{ color: "#059669", marginLeft: "0.5rem" }}>✓ 쿠폰 자동 발급 완료</span>}
                        {w.couponIssueStatus === "failed" && <span style={{ color: "#dc2626", marginLeft: "0.5rem" }}>⚠ 쿠폰 발급 실패 — 수동 발급 필요</span>}
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleStartKeywordEvent} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                  <input
                    className="admin-input"
                    value={keywordInput}
                    onChange={(e) => setKeywordInput(e.target.value)}
                    placeholder="정답 키워드 (예: 아임모델 라이브)"
                    maxLength={40}
                  />
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", whiteSpace: "nowrap" }}>
                    <label style={{ fontSize: "0.8125rem", fontWeight: 600, color: "#374151" }}>우승 인원</label>
                    <input className="admin-input" type="number" min={1} value={keywordWinnerCount} onChange={(e) => setKeywordWinnerCount(e.target.value)} placeholder="1" style={{ width: "70px", textAlign: "center" }} />
                    <span style={{ fontSize: "0.8125rem", color: "#374151" }}>명</span>
                    <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "#db2777", background: "#fdf2f8", padding: "2px 8px", borderRadius: "999px" }}>선착순 자동 우승</span>
                  </div>
                  <input
                    className="admin-input"
                    value={keywordPrizeLabel}
                    onChange={(e) => setKeywordPrizeLabel(e.target.value)}
                    placeholder="경품 설명 (예: 배송비 무료 쿠폰, 20% 할인 쿠폰)"
                    maxLength={60}
                  />
                  <div>
                    <label style={{ fontSize: "0.75rem", fontWeight: 600, color: "#6b7280", display: "block", marginBottom: "0.375rem" }}>
                      자동 발급할 쿠폰 (선택 — 아임모델 공화국 쿠폰 템플릿)
                    </label>
                    <select
                      className="admin-input"
                      value={keywordCouponTemplateId}
                      onChange={(e) => setKeywordCouponTemplateId(e.target.value)}
                    >
                      <option value="">쿠폰 자동발급 안 함 (수동 처리)</option>
                      {couponTemplatesLoading ? (
                        <option disabled>불러오는 중...</option>
                      ) : (
                        couponTemplates.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))
                      )}
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={keywordSubmitting || stream.status !== "live"}
                    className="admin-btn admin-btn-primary"
                    style={{ alignSelf: "flex-end" }}
                  >
                    {stream.status !== "live" ? "방송 중에만 시작 가능" : "🎯 이벤트 시작"}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>

        {/* 오른쪽: 채팅 및 시청자 모니터링 */}
        <div className="control-right-pane">
          <div className="admin-card control-card monitoring-chat-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="admin-card-title">💬 실시간 채팅 모니터</h2>
              <span style={{ fontSize: "0.8125rem", color: "#9ca3af" }}>
                시청자 수: {stream.viewerCount}명
              </span>
            </div>

            {/* 채팅 핀 공지 */}
            <div style={{ marginTop: "0.75rem" }}>
              {stream.pinnedMessage ? (
                <div style={{
                  display: "flex", alignItems: "center", gap: "0.5rem",
                  background: "#fdf2f8", border: "1px solid #fbcfe8",
                  borderRadius: "8px", padding: "0.5rem 0.75rem",
                }}>
                  <span style={{ fontSize: "0.8125rem", flex: 1 }}>📌 {stream.pinnedMessage}</span>
                  <button
                    onClick={() => handleSavePinnedMessage(null)}
                    disabled={pinnedSaving}
                    className="admin-btn admin-btn-secondary admin-btn-sm"
                  >
                    해제
                  </button>
                </div>
              ) : (
                <div style={{ display: "flex", gap: "0.5rem" }}>
                  <input
                    className="admin-input"
                    value={pinnedInput}
                    onChange={(e) => setPinnedInput(e.target.value)}
                    placeholder="채팅창 상단에 고정할 공지 입력..."
                    maxLength={120}
                    style={{ fontSize: "0.8125rem" }}
                  />
                  <button
                    onClick={() => handleSavePinnedMessage(pinnedInput.trim() || null)}
                    disabled={pinnedSaving || !pinnedInput.trim()}
                    className="admin-btn admin-btn-primary admin-btn-sm"
                    style={{ flexShrink: 0 }}
                  >
                    📌 고정
                  </button>
                </div>
              )}
            </div>

            <div className="chat-logs-area">
              {chats.length === 0 ? (
                <p style={{ padding: "2rem", textAlign: "center", color: "#9ca3af", fontSize: "0.875rem" }}>
                  아직 채팅이 없습니다.
                </p>
              ) : (
                chats.map((c) => (
                  <div key={c.id} className="chat-log-item">
                    <span className={`chat-log-name${c.nickname === "아임모델 라이브" ? " admin-official" : ""}`}>
                      {c.nickname}:
                    </span>
                    <span className="chat-log-msg">{c.message}</span>
                  </div>
                ))
              )}
            </div>

            {/* 어드민 실시간 답변 전송 */}
            <form onSubmit={handleSendAdminChat} className="admin-chat-form">
              <input
                className="admin-chat-input"
                value={adminMessage}
                onChange={(e) => setAdminMessage(e.target.value)}
                placeholder="아임모델 라이브 이름으로 답변 메시지 전송..."
              />
              <button type="submit" className="admin-chat-send-btn">
                전송
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* 스타일 */}
      <style jsx>{`
        .control-layout {
          display: grid;
          grid-template-columns: 1.2fr 1fr 1fr;
          gap: 1.5rem;
          margin-top: 1rem;
          align-items: start;
        }
        
        .control-card {
          padding: 1.5rem;
          min-height: 250px;
        }

        .live-pulse {
          color: #e11d48;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .live-pulse::before {
          content: "";
          display: inline-block;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #e11d48;
          animation: adminPulse 1.5s infinite ease-in-out;
        }

        .upcoming-badge-styled {
          background-color: #fef3c7;
          color: #d97706;
          padding: 0.375rem 0.75rem;
          border-radius: 9999px;
          font-size: 0.875rem;
          font-weight: 700;
        }

        .ended-badge-styled {
          background-color: #f3f4f6;
          color: #4b5563;
          padding: 0.375rem 0.75rem;
          border-radius: 9999px;
          font-size: 0.875rem;
          font-weight: 700;
        }

        .control-product-list {
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
          margin-top: 1rem;
        }

        .control-product-card {
          border: 1px solid #e5e7eb;
          border-radius: 10px;
          padding: 1rem;
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: #f9fafb;
          transition: border-color 0.2s, background-color 0.2s;
        }
        .control-product-card.featured {
          border-color: #db2777;
          background: #fdf2f8;
        }

        .live-badge-styled {
          background-color: #db2777;
          color: #fff;
          font-size: 0.75rem;
          font-weight: 700;
          padding: 0.375rem 0.75rem;
          border-radius: 6px;
        }

        .monitoring-chat-card {
          display: flex;
          flex-direction: column;
          height: 480px;
        }

        .chat-logs-area {
          flex: 1;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          background: #f9fafb;
          padding: 0.75rem;
          overflow-y: auto;
          margin-top: 1rem;
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
        }

        .chat-log-item {
          font-size: 0.8125rem;
          line-height: 1.4;
          word-break: break-all;
        }

        .chat-log-name {
          font-weight: 700;
          color: #4b5563;
          margin-right: 6px;
        }

        .chat-log-msg {
          color: #1f2937;
        }

        .chat-log-name.admin-official {
          color: #db2777;
          background: #fdf2f8;
          padding: 2px 6px;
          border-radius: 4px;
          font-weight: 800;
          border: 1px solid #fbcfe8;
        }

        .admin-chat-form {
          display: flex;
          gap: 0.5rem;
          margin-top: 1rem;
        }

        .admin-chat-input {
          flex: 1;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 0.5rem 0.75rem;
          font-size: 0.8125rem;
          background: #fff;
          color: #171717;
        }
        .admin-chat-input:focus {
          outline: none;
          border-color: #db2777;
        }

        .admin-chat-send-btn {
          background: #db2777;
          border: none;
          color: #fff;
          padding: 0.5rem 1rem;
          border-radius: 8px;
          font-size: 0.8125rem;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.2s;
        }
        .admin-chat-send-btn:hover {
          background: #be185d;
        }

        @keyframes adminPulse {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.1); opacity: 0.4; }
        }

        /* 5분 전 경고 배너 */
        .control-alert-banner {
          display: flex;
          align-items: center;
          gap: 1rem;
          background: linear-gradient(135deg, #dc2626 0%, #b91c1c 100%);
          color: #fff;
          padding: 1rem 1.5rem;
          border-radius: 12px;
          margin-bottom: 1.25rem;
          animation: alertPulse 2s infinite ease-in-out;
          box-shadow: 0 4px 20px rgba(220,38,38,0.35);
        }
        .control-alert-icon {
          font-size: 1.75rem;
          flex-shrink: 0;
        }
        .control-alert-text {
          flex: 1;
          font-size: 0.9375rem;
          line-height: 1.5;
        }
        .control-alert-close {
          background: rgba(255,255,255,0.2);
          border: none;
          color: #fff;
          width: 28px;
          height: 28px;
          border-radius: 50%;
          cursor: pointer;
          font-size: 0.875rem;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          transition: background 0.15s;
        }
        .control-alert-close:hover {
          background: rgba(255,255,255,0.35);
        }
        @keyframes alertPulse {
          0%, 100% { opacity: 1; box-shadow: 0 4px 20px rgba(220,38,38,0.35); }
          50% { opacity: 0.88; box-shadow: 0 4px 30px rgba(220,38,38,0.55); }
        }

        /* PRISM 퀴 가이드 커드 */
        .prism-guide-card {
          background: linear-gradient(135deg, #f8f0ff 0%, #fdf4ff 100%);
          border: 1.5px solid #e9d5ff;
        }
        .prism-guide-steps {
          list-style: none;
          padding: 0;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 0.625rem;
        }
        .prism-guide-steps li {
          display: flex;
          align-items: flex-start;
          gap: 0.625rem;
          font-size: 0.8125rem;
          color: #374151;
          line-height: 1.5;
        }
        .guide-step-num {
          background: #7c3aed;
          color: #fff;
          font-size: 0.6875rem;
          font-weight: 700;
          min-width: 20px;
          height: 20px;
          border-radius: 50%;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          margin-top: 2px;
        }

        @media (max-width: 1024px) {
          .control-layout {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </>
  );
}
