"use client";

// ============================================================
// LiveRoomClient — 실시간 라이브 스트리밍 룸 (Client Component)
// ============================================================

import { useCallback, useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import type Hls from "hls.js";
import { useAuthStore } from "@/store/auth.store";
import RpsGameCard from "./RpsGameCard";
import AuctionCard from "./AuctionCard";
import LiveProductSheet from "./LiveProductSheet";
import { useCartStore } from "@/store/cart.store";

interface Product {
  id: string;
  name: string;
  slug: string;
  basePrice: number;
  salePrice: number | null;
  images: { url: string }[];
  isActive: boolean;
  description?: string | null;
  stockQuantity?: number;
  soldCount?: number;
  isLiveDeal?: boolean;
  dealEndsAt?: string | null;
}

const LOW_STOCK_THRESHOLD = 10;

interface CartToast {
  id: string;
  nickname: string;
  productName: string;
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
  activeProductId: string | null;
  pinnedMessage?: string | null;
  viewerCount: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  scheduledAt: string | null;
  products: Product[];
  isSubscribed?: boolean;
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

interface KeywordEvent {
  id: string;
  status: "active" | "ended" | "cancelled";
  prizeLabel: string;
  winnerCount: number;
  currentWinners: number;
  winners: GameWinner[];
  entryCount: number;
  myEntry: { isWinner: boolean } | null;
}

interface LiveRoomClientProps {
  initialStream: LiveStream;
  initialChats: ChatMessage[];
}

// 뷰티 컨셉의 무료 고화질 루핑 비디오 예시
const MOCK_BEAUTY_VIDEO_URL =
  "https://assets.mixkit.co/videos/preview/mixkit-beautiful-woman-applying-makeup-44445-large.mp4";

export default function LiveRoomClient({ initialStream, initialChats }: LiveRoomClientProps) {
  const [stream, setStream] = useState<LiveStream>(initialStream);
  const [chats, setChats] = useState<ChatMessage[]>(initialChats);
  const [message, setMessage] = useState("");
  const { isLoggedIn, masterUser } = useAuthStore();
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);

  // 음소거 관련 상태 (브라우저 자동재생 음소거 정책 우회용)
  const [isMuted, setIsMuted] = useState(true);
  const ytRef = useRef<HTMLIFrameElement>(null);

  // ── HLS(.m3u8) 재생 관련 (Safari 외 브라우저는 hls.js 필요) ──────
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [videoError, setVideoError] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false); // 세로 영상이면 모바일에서 플레이어를 키움

  // ── 슬라이드업 상품 패널 상태 ────────────────────────────────
  const [panelProduct, setPanelProduct] = useState<Product | null>(null);
  const cardTouchY = useRef(0);
  const addToCart = useCartStore((s) => s.addItem);

  // ── 장바구니 담기 토스트 상태 ─────────────────────────────────
  const [cartToasts, setCartToasts] = useState<CartToast[]>([]);

  // ── 전체 상품 목록 바텀시트 ────────────────────────────────────
  const [showProductList, setShowProductList] = useState(false);

  // ── 방송 시작 알림 구독 ─────────────────────────────────────
  const [subscribed, setSubscribed] = useState(!!initialStream.isSubscribed);
  const [subscribing, setSubscribing] = useState(false);
  const prevStatusRef = useRef(initialStream.status);

  // ── 미니게임 (선착순 댓글 이벤트) ─────────────────────────────
  const [keywordEvent, setKeywordEvent] = useState<KeywordEvent | null>(null);
  const [keywordToast, setKeywordToast] = useState<{ isWinner: boolean; matched: boolean; prizeLabel?: string; winnerRank?: number; winnerCount?: number } | null>(null);
  const seenKeywordEventIdRef = useRef<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const heartsContainerRef = useRef<HTMLDivElement>(null);
  const chatPaneRef = useRef<HTMLDivElement>(null);

  // ── 대기 화면 카운트다운 타이머 ────────────────────────────────
  const [countdown, setCountdown] = useState<{ days: number; hours: number; mins: number; secs: number } | null>(null);

  useEffect(() => {
    if (stream.status !== "upcoming" || !stream.scheduledAt) {
      setCountdown(null);
      return;
    }
    const tick = () => {
      const diff = new Date(stream.scheduledAt!).getTime() - Date.now();
      if (diff <= 0) { setCountdown(null); return; }
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setCountdown({ days, hours, mins, secs });
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [stream.status, stream.scheduledAt]);

  // ── 라이브/리플레이 영상 재생 (IVS HLS(.m3u8)는 hls.js 없이 Safari 외 브라우저에서 재생 불가) ──
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const url =
      stream.status === "live"
        ? stream.streamUrl || MOCK_BEAUTY_VIDEO_URL
        : stream.replayUrl || MOCK_BEAUTY_VIDEO_URL;

    // youtube/vimeo 등 임베드 URL은 iframe으로 렌더링되어 video 엘리먼트가 없으므로 여기서 걸러짐
    if (getEmbedUrl(url).type !== "direct") return;

    setVideoError(false);
    let cancelled = false;
    const isHlsSource = url.includes(".m3u8");

    if (isHlsSource) {
      import("hls.js")
        .then(({ default: HlsCtor }) => {
          if (cancelled) return;
          if (HlsCtor.isSupported()) {
            const hls = new HlsCtor({ autoStartLoad: true });
            hls.loadSource(url);
            hls.attachMedia(video);
            hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
              video.play().catch(() => {});
            });
            // 끊김 시 바로 포기하지 않고 hls.js 표준 복구 시도 (이전엔 한 번만 끊겨도 "영상을 불러올 수 없습니다"로 멈춰 재입장 필요)
            hls.on(HlsCtor.Events.ERROR, (_event, data) => {
              if (!data.fatal) return;
              if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) hls.startLoad();
              else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
              else setVideoError(true);
            });
            hlsRef.current = hls;
          } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
            // Safari 네이티브 HLS 지원
            video.src = url;
            video.play().catch(() => {});
          } else {
            setVideoError(true);
          }
        })
        .catch(() => setVideoError(true));
    } else {
      // MP4 등 일반 영상 (리플레이/목업)
      video.src = url;
      video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      hlsRef.current?.destroy();
      hlsRef.current = null;
    };
  }, [stream.status, stream.streamUrl, stream.replayUrl]);

  // ── 진행 중인 전시 상품 찾기 ──────────────────────────────
  useEffect(() => {
    if (stream.activeProductId) {
      const prod = stream.products.find((p) => p.id === stream.activeProductId);
      setActiveProduct(prod || null);
    } else {
      setActiveProduct(null);
    }
  }, [stream.activeProductId, stream.products]);

  // ── 폴링 방식 실시간 연동 (Supabase Realtime이 커스텀 스키마 미지원으로 폴링으로 대체) ──
  // 어드민 제어실(/admin/live/[id]/control)과 동일한 방식: 채팅 5초, 방송 상태 10초 주기 폴링
  useEffect(() => {
    if (!stream.id) return;

    // 채팅 폴링: 5초마다 최신 메시지 목록으로 갱신
    const chatTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/live/${stream.id}/chat`);
        const { data, success } = await res.json();
        if (success && data) {
          setChats(data);
        }
      } catch (e) {
        console.error("[ChatPoll]", e);
      }
    }, 5000);

    // 미니게임(선착순 댓글 이벤트) 폴링: 5초마다 갱신 (새 이벤트 시작/종료를 빠르게 감지)
    const keywordTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/live/${stream.id}/keyword-event`);
        const { data, success } = await res.json();
        if (success) {
          if (data && data.id !== seenKeywordEventIdRef.current) {
            // 새 이벤트로 전환됨 — 이전 이벤트의 결과 토스트 초기화
            setKeywordToast(null);
            seenKeywordEventIdRef.current = data.id;
          }
          setKeywordEvent(data);
        }
      } catch (e) {
        console.error("[KeywordEventPoll]", e);
      }
    }, 5000);

    // 방송 상태 + 시청자 수 + 전시상품 폴링: 10초마다 갱신
    const streamTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/live/${stream.id}`);
        const { data, success } = await res.json();
        if (success && data) {
          // 대기 → 방송 시작 전환 감지: 알림 신청자에게 브라우저 알림 발송
          if (prevStatusRef.current === "upcoming" && data.status === "live" && subscribed) {
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
              new Notification(`${data.streamerName}님의 라이브가 시작됐어요!`, {
                body: data.title,
                icon: "/favicon.ico",
                tag: `live-start-${data.id}`,
              });
            }
          }
          prevStatusRef.current = data.status;

          setStream((prev) => ({
            ...prev,
            status: data.status,
            activeProductId: data.activeProductId,
            pinnedMessage: data.pinnedMessage,
            viewerCount: data.viewerCount,
            streamUrl: data.streamUrl, // 유튜브 방송은 시작할 때 주소가 정해진다
            replayUrl: data.replayUrl,
            startedAt: data.startedAt,
            endedAt: data.endedAt,
            products: data.products ?? prev.products,
          }));
        }
      } catch (e) {
        console.error("[StreamPoll]", e);
      }
    }, 10000);

    return () => {
      clearInterval(chatTimer);
      clearInterval(keywordTimer);
      clearInterval(streamTimer);
    };
  }, [stream.id]);

  // 최초 진입 시 진행 중인 이벤트가 있는지 즉시 확인 (5초 폴링 대기 없이)
  useEffect(() => {
    if (!stream.id) return;
    fetch(`/api/live/${stream.id}/keyword-event`)
      .then((res) => res.json())
      .then(({ data, success }) => {
        if (success && data) {
          seenKeywordEventIdRef.current = data.id;
          setKeywordEvent(data);
        }
      })
      .catch(() => {});
  }, [stream.id]);

  // ── 시청자 수 집계 (방송 입장/이탈 시 viewer_count 증감) ──────
  useEffect(() => {
    if (stream.status !== "live") return;

    fetch(`/api/live/${stream.id}/view`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "join" }),
    }).catch(() => {});

    const leave = () => {
      navigator.sendBeacon(
        `/api/live/${stream.id}/view`,
        new Blob([JSON.stringify({ action: "leave" })], { type: "application/json" })
      );
    };

    window.addEventListener("pagehide", leave);
    return () => {
      leave();
      window.removeEventListener("pagehide", leave);
    };
  }, [stream.id, stream.status]);

  // 채팅 스크롤 제어
  useEffect(() => {
    // scrollIntoView는 페이지 전체까지 스크롤시켜 방송 화면을 보던 사용자를 채팅으로 끌어내림 → 채팅 박스만 스크롤
    const box = chatEndRef.current?.parentElement;
    box?.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
  }, [chats]);

  // ── 모바일 키보드 대응 (visualViewport) ────────────────────────
  // 키보드가 올라올 때 채팅 입력란이 가려지지 않도록 뷰포트 높이를 동적으로 조절
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const handleResize = () => {
      if (chatPaneRef.current) {
        // 키보드가 올라오면 남은 뷰포트 높이를 채팅 패널에 반영
        const availableHeight = vv.height;
        chatPaneRef.current.style.height = `${availableHeight}px`;
        // 최신 채팅 메시지로 스크롤
        const box = chatEndRef.current?.parentElement;
        if (box) box.scrollTop = box.scrollHeight;
      }
    };

    const handleScroll = () => {
      if (chatPaneRef.current) {
        chatPaneRef.current.style.top = `${vv.offsetTop}px`;
      }
    };

    vv.addEventListener("resize", handleResize);
    vv.addEventListener("scroll", handleScroll);

    return () => {
      vv.removeEventListener("resize", handleResize);
      vv.removeEventListener("scroll", handleScroll);
    };
  }, []);

  // ── 채팅 메시지 전송 ──────────────────────────────────────
  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || !isLoggedIn) return;

    const chatContent = message;
    setMessage(""); // 즉시 인풋 비우기

    try {
      const res = await fetch(`/api/live/${stream.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: chatContent }),
      });

      const { success, error, keywordEvent: keywordEventResult } = await res.json();
      if (!success) {
        console.error("Failed to persist chat:", error);
      } else if (keywordEventResult) {
        setKeywordToast(keywordEventResult);
      }
    } catch (e) {
      console.error(e);
    }
  };

  // ── 슬라이드업 패널 열기 ────────────────────────────────────
  const handleClosePanel = useCallback(() => setPanelProduct(null), []);

  // ── 장바구니 담기 처리 (성공하면 null, 실패하면 안내 문구) ─────
  const handleAddToCart = async (product: Product, variantId: string | undefined, quantity: number) => {
    const result = await addToCart(product.id, variantId, quantity);
    if (!result.success) return result.message;
    // 라이브 방송 유입 구매 귀속 추적 (정산/매출 분석용)
    sessionStorage.setItem("last_live_stream_id", stream.id);
    const toastId = `${Date.now()}-${Math.random()}`;
    setCartToasts((prev) => [...prev, { id: toastId, nickname: masterUser?.name || "고객", productName: product.name }]);
    setTimeout(() => setCartToasts((prev) => prev.filter((t) => t.id !== toastId)), 3500);
    handleClosePanel();
    return null;
  };

  // ── 방송 시작 알림 구독 토글 ────────────────────────────────
  const handleToggleSubscribe = async () => {
    if (!isLoggedIn) {
      window.location.href = `/login?redirect=/live/${stream.id}`;
      return;
    }
    if (subscribing) return;

    setSubscribing(true);
    try {
      if (subscribed) {
        const res = await fetch(`/api/live/${stream.id}/subscribe`, { method: "DELETE" });
        const { success } = await res.json();
        if (success) setSubscribed(false);
      } else {
        // 브라우저 알림 권한 요청 (탭이 열려있는 동안 방송 시작 시 알림 표시)
        if (typeof Notification !== "undefined" && Notification.permission === "default") {
          await Notification.requestPermission();
        }
        const res = await fetch(`/api/live/${stream.id}/subscribe`, { method: "POST" });
        const { success } = await res.json();
        if (success) setSubscribed(true);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSubscribing(false);
    }
  };

  // ── 하트 인터랙션 (Popping Hearts) ─────────────────────────
  const handleLike = () => {
    if (!heartsContainerRef.current) return;

    const heart = document.createElement("div");
    heart.className = "popping-heart";
    heart.innerHTML = "❤️";
    
    // 무작위 위치 및 크기 설정
    const randomLeft = Math.random() * 50 + 25; // 25% ~ 75% (짤림 방지 중앙 분산)
    const randomSize = Math.random() * 1.5 + 1; // 1rem ~ 2.5rem
    const randomRotate = Math.random() * 40 - 20; // -20deg ~ 20deg

    heart.style.left = `${randomLeft}%`;
    heart.style.fontSize = `${randomSize}rem`;
    heart.style.transform = `rotate(${randomRotate}deg)`;

    heartsContainerRef.current.appendChild(heart);

    // 애니메이션이 끝나면 요소 제거
    setTimeout(() => {
      heart.remove();
    }, 2000);
  };

  // 비디오 소스 결정
  const videoUrl =
    stream.status === "live"
      ? stream.streamUrl || MOCK_BEAUTY_VIDEO_URL
      : stream.replayUrl || MOCK_BEAUTY_VIDEO_URL;

  // upcoming 상태라면 대기 화면을 노출해줌
  if (stream.status === "upcoming") {
    return (
      <div className="liveroom-root">
        <div className="upcoming-waiting-room">
          <div className="waiting-glow-bg" />
          <div className="waiting-card">
            <div className="waiting-badge">COMING SOON</div>
            <h2 className="waiting-host">{stream.streamerName}의 라이브 쇼핑</h2>
            <h1 className="waiting-title">{stream.title}</h1>
            {stream.description && <p className="waiting-desc">{stream.description}</p>}

            {countdown ? (
              <div className="countdown-wrapper">
                <p className="countdown-label">방송 시작까지</p>
                <div className="countdown-tiles">
                  {countdown.days > 0 && (
                    <div className="countdown-tile">
                      <span className="countdown-num">{String(countdown.days).padStart(2,"0")}</span>
                      <span className="countdown-unit">일</span>
                    </div>
                  )}
                  <div className="countdown-tile">
                    <span className="countdown-num">{String(countdown.hours).padStart(2,"0")}</span>
                    <span className="countdown-unit">시간</span>
                  </div>
                  <div className="countdown-sep">:</div>
                  <div className="countdown-tile">
                    <span className="countdown-num">{String(countdown.mins).padStart(2,"0")}</span>
                    <span className="countdown-unit">분</span>
                  </div>
                  <div className="countdown-sep">:</div>
                  <div className="countdown-tile">
                    <span className="countdown-num">{String(countdown.secs).padStart(2,"0")}</span>
                    <span className="countdown-unit">초</span>
                  </div>
                </div>
              </div>
            ) : stream.scheduledAt ? (
              <p className="waiting-time-info">
                {new Date(stream.scheduledAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })} 예정
              </p>
            ) : (
              <p className="waiting-time-info">일정 미정 — 먹 눈요를 보내주세요!</p>
            )}

            <button
              onClick={handleToggleSubscribe}
              disabled={subscribing}
              className={`waiting-notify-btn${subscribed ? " subscribed" : ""}`}
            >
              {subscribed ? "🔔 알림 신청 완료" : "🔕 방송 시작 알림 신청"}
            </button>

            {stream.products.length > 0 && (
              <div className="waiting-products">
                <p className="waiting-products-label">게시예정 특가 상품</p>
                <div className="waiting-product-list">
                  {stream.products.slice(0, 3).map((p) => (
                    <div key={p.id} className="waiting-prod-pill">
                      <span>{p.name}</span>
                      {p.salePrice && (
                        <span className="waiting-prod-price">{p.salePrice.toLocaleString()}원</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <style>{`
          .upcoming-waiting-room {
            min-height: 100vh;
            background: linear-gradient(145deg, #0f0524 0%, #1e0a3c 40%, #0f172a 100%);
            display: flex;
            align-items: center;
            justify-content: center;
            position: relative;
            overflow: hidden;
            padding: 2rem;
          }
          .waiting-glow-bg {
            position: absolute;
            width: 600px;
            height: 600px;
            border-radius: 50%;
            background: radial-gradient(circle, rgba(219,39,119,0.18) 0%, transparent 70%);
            top: 50%;
            left: 50%;
            transform: translate(-50%,-50%);
            pointer-events: none;
          }
          .waiting-card {
            position: relative;
            z-index: 1;
            max-width: 560px;
            width: 100%;
            text-align: center;
            padding: 3rem 2.5rem;
            border-radius: 24px;
            background: rgba(255,255,255,0.04);
            border: 1px solid rgba(255,255,255,0.1);
            backdrop-filter: blur(16px);
            box-shadow: 0 25px 60px rgba(0,0,0,0.4);
          }
          .waiting-badge {
            display: inline-block;
            background: linear-gradient(135deg, #db2777 0%, #7c3aed 100%);
            color: #fff;
            font-size: 0.6875rem;
            font-weight: 900;
            letter-spacing: 0.15em;
            padding: 5px 16px;
            border-radius: 9999px;
            margin-bottom: 1.25rem;
          }
          .waiting-host {
            font-size: 0.875rem;
            color: rgba(255,255,255,0.5);
            font-weight: 500;
            margin-bottom: 0.5rem;
          }
          .waiting-title {
            font-size: 1.625rem;
            font-weight: 900;
            color: #fff;
            line-height: 1.3;
            margin-bottom: 0.75rem;
          }
          .waiting-desc {
            font-size: 0.9rem;
            color: rgba(255,255,255,0.55);
            margin-bottom: 1.5rem;
          }
          .countdown-wrapper {
            margin: 1.75rem 0;
          }
          .countdown-label {
            font-size: 0.75rem;
            color: rgba(255,255,255,0.4);
            letter-spacing: 0.1em;
            text-transform: uppercase;
            margin-bottom: 0.75rem;
          }
          .countdown-tiles {
            display: flex;
            align-items: center;
            justify-content: center;
            gap: 0.5rem;
          }
          .countdown-tile {
            display: flex;
            flex-direction: column;
            align-items: center;
            background: rgba(255,255,255,0.08);
            border: 1px solid rgba(255,255,255,0.12);
            border-radius: 12px;
            padding: 0.75rem 1rem;
            min-width: 64px;
          }
          .countdown-num {
            font-size: 2rem;
            font-weight: 900;
            color: #fff;
            line-height: 1;
            font-variant-numeric: tabular-nums;
          }
          .countdown-unit {
            font-size: 0.6875rem;
            color: rgba(255,255,255,0.4);
            margin-top: 4px;
          }
          .countdown-sep {
            font-size: 1.75rem;
            font-weight: 900;
            color: rgba(255,255,255,0.3);
            margin-bottom: 16px;
          }
          .waiting-time-info {
            font-size: 0.9375rem;
            color: rgba(255,255,255,0.55);
            margin: 1.5rem 0;
          }
          .waiting-notify-btn {
            display: inline-flex;
            align-items: center;
            gap: 0.5rem;
            background: rgba(255,255,255,0.08);
            border: 1px solid rgba(255,255,255,0.18);
            color: #fff;
            font-size: 0.875rem;
            font-weight: 700;
            padding: 0.75rem 1.5rem;
            border-radius: 9999px;
            cursor: pointer;
            transition: background 0.2s, border-color 0.2s;
            margin-top: 0.5rem;
          }
          .waiting-notify-btn:hover {
            background: rgba(255,255,255,0.14);
          }
          .waiting-notify-btn.subscribed {
            background: linear-gradient(135deg, #db2777 0%, #7c3aed 100%);
            border-color: transparent;
          }
          .waiting-products {
            margin-top: 2rem;
            padding-top: 1.5rem;
            border-top: 1px solid rgba(255,255,255,0.08);
          }
          .waiting-products-label {
            font-size: 0.75rem;
            color: rgba(255,255,255,0.4);
            letter-spacing: 0.08em;
            text-transform: uppercase;
            margin-bottom: 0.75rem;
          }
          .waiting-product-list {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5rem;
            justify-content: center;
          }
          .waiting-prod-pill {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            background: rgba(219,39,119,0.15);
            border: 1px solid rgba(219,39,119,0.3);
            border-radius: 9999px;
            padding: 6px 14px;
            font-size: 0.8125rem;
            color: #fbcfe8;
            font-weight: 600;
          }
          .waiting-prod-price {
            color: #f9a8d4;
            font-weight: 800;
          }
        `}</style>
      </div>
    );
  }

  const embed = getEmbedUrl(videoUrl || "");
  const ytLive = embed.type === "youtube" && stream.status === "live";

  return (
    <div className={`liveroom-root${isPortrait || ytLive ? " portrait" : ""}`}>
      <div className="liveroom-container">
        
        {/* 왼쪽: 비디오 스트리밍 영역 */}
        <div className="liveroom-video-pane">
          <div className="video-player-wrapper">
             {embed.type !== "direct" ? (
              <iframe
                ref={ytRef}
                title={stream.title}
                // shortcut: 유튜브 라이브는 모두 세로로 본다, 가로 방송을 하게 되면 비율을 저장해 구분할 것
                src={ytLive ? `${embed.url}?autoplay=1&mute=1&playsinline=1&rel=0&enablejsapi=1` : embed.url}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="live-video-element"
                style={{ width: "100%", height: "100%", border: "none" }}
              />
            ) : videoError ? (
              <div className="live-video-fallback">
                {stream.coverImageUrl && (
                  <Image
                    src={stream.coverImageUrl}
                    alt={stream.title}
                    fill
                    sizes="800px"
                    style={{ objectFit: "cover", opacity: 0.5 }}
                  />
                )}
                <span className="live-video-fallback-msg">영상을 불러올 수 없습니다</span>
              </div>
            ) : (
              <video
                ref={videoRef}
                autoPlay
                muted={isMuted}
                loop
                playsInline
                controls
                className="live-video-element"
                onError={() => setVideoError(true)}
                onLoadedMetadata={(e) => setIsPortrait(e.currentTarget.videoHeight > e.currentTarget.videoWidth)}
              />
            )}

            {/* 음소거 해제 플로팅 버튼 */}
            {isMuted && (ytLive || embed.type === "direct") && !videoError && (
              <button
                onClick={() => {
                  setIsMuted(false);
                  if (ytLive) ytRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func: "unMute", args: [] }), "https://www.youtube.com");
                }}
                className="unmute-overlay-btn"
                title="소리 켜기"
              >
                <span className="unmute-icon">🔇</span>
                <span className="unmute-text">눌러서 소리 켜기</span>
              </button>
            )}

            {/* 비디오 위의 메타 오버레이 */}
            <div className="video-overlay-top">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                  {stream.status === "live" ? (
                    <span className="overlay-badge live-badge">LIVE</span>
                  ) : (
                    <span className="overlay-badge replay-badge">다시보기</span>
                  )}
                  <span className="overlay-viewers">👤 {stream.viewerCount.toLocaleString()}명</span>
                </div>
                <div style={{ display: "flex", gap: "0.375rem" }}>
                  {stream.products.length > 0 && (
                    <button
                      onClick={() => setShowProductList(true)}
                      className="overlay-product-list-btn"
                      style={{ pointerEvents: "auto" }}
                    >
                      🛍️ 상품 {stream.products.length}
                    </button>
                  )}
                </div>
              </div>
              <h2 className="overlay-stream-title">{stream.title}</h2>
            </div>

            {/* 하트 파티클 컨테이너 */}
            <div ref={heartsContainerRef} className="hearts-container" />

            {/* 실시간 전시 상품 오버레이 팝업 */}
            {activeProduct && (
              <div className="floating-live-product-wrap">
                {/* 누르거나 위로 밀면 상품 창이 올라온다 */}
                <button
                  type="button"
                  className="featured-product-overlay-card"
                  aria-label={`${activeProduct.name} 상세 보기`}
                  onClick={() => setPanelProduct(activeProduct)}
                  onTouchStart={(e) => { cardTouchY.current = e.touches[0].clientY; }}
                  onTouchEnd={(e) => { if (cardTouchY.current - e.changedTouches[0].clientY > 24) setPanelProduct(activeProduct); }}
                >
                  <span className="overlay-prod-image">
                    {pimg(activeProduct) ? (
                      <Image unoptimized src={pimg(activeProduct)!} alt="" fill sizes="48px" style={{ objectFit: "cover" }} />
                    ) : (
                      "💄"
                    )}
                  </span>
                  <span className="overlay-prod-text">
                    <span className="overlay-prod-name">{activeProduct.name}</span>
                    <span className="overlay-prod-price">
                      <strong>{(activeProduct.salePrice ?? activeProduct.basePrice).toLocaleString()}원</strong>
                      {isSoldOut(activeProduct) ? (
                        <span className="live-urgency-badge soldout">품절</span>
                      ) : isActiveLiveDeal(activeProduct) ? (
                        <span className="live-urgency-badge deal">⚡ 라이브특가{activeProduct.dealEndsAt ? ` · ${formatDealCountdown(activeProduct.dealEndsAt)}` : ""}</span>
                      ) : isLowStock(activeProduct) ? (
                        <span className="live-urgency-badge lowstock">🔥 {activeProduct.stockQuantity}개 남음</span>
                      ) : null}
                    </span>
                  </span>
                  <span className="overlay-prod-open">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
                    상세
                  </span>
                </button>
              </div>
            )}

            {/* 플로팅 좋아요 버튼 */}
            <button onClick={handleLike} className="floating-like-btn" aria-label="좋아요">
              💖
            </button>
          </div>

          {/* 스트리밍 정보 하단 */}
          <div className="stream-detail-info">
            <div className="stream-streamer-avatar">👩‍💼</div>
            <div style={{ flex: 1 }}>
              <div className="streamer-name">{stream.streamerName}</div>
              <p className="stream-description">{stream.description || "아임모델 라이브 쇼핑에 오신 것을 환영합니다!"}</p>
            </div>
            {/* 주문서 버튼: 영상 위에 겹치면 화면을 가려서 영상 아래 정보줄로 이동 */}
            {stream.orderFormUrl && (
              <a
                href={stream.orderFormUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="overlay-product-list-btn overlay-order-form-btn"
                style={{ textDecoration: "none", flexShrink: 0, alignSelf: "center" }}
              >
                📝 주문서 작성
              </a>
            )}
          </div>
        </div>

        {/* 오른쪽: 채팅 패널 */}
        <div ref={chatPaneRef} className="liveroom-chat-pane" style={{ position: "relative" }}>
          {/* 장바구니 담기 토스트 */}
          {cartToasts.length > 0 && (
            <div className="cart-toast-container">
              {cartToasts.map((toast) => (
                <div key={toast.id} className="cart-toast-item">
                  🛒 <strong>{toast.nickname}</strong>님이 <strong>{toast.productName}</strong>을(를) 장바구니에 담았습니다!
                </div>
              ))}
            </div>
          )}
          <div className="chat-header">
            <h3>실시간 채팅</h3>
          </div>

          <AuctionCard streamId={stream.id} isLoggedIn={isLoggedIn} />
          <RpsGameCard streamId={stream.id} hostName={stream.streamerName} isLoggedIn={isLoggedIn} />

          {/* 미니게임: 선착순 댓글 이벤트 — 정답 키워드는 방송에서 구두로만 안내됨 */}
          {keywordEvent && keywordEvent.status === "active" && (
            <div className="game-banner">
              <div className="game-banner-title">
                🎯 선착순 댓글 이벤트 진행 중! 방송에서 안내하는 키워드를 채팅에 입력해 보세요
              </div>
              <div className="game-banner-prize">
                🎁 경품: {keywordEvent.prizeLabel}
                {keywordEvent.winnerCount > 1 && ` · 선착순 ${keywordEvent.winnerCount}명`}
              </div>
              {keywordToast ? (
                <div className={`game-result${keywordToast.isWinner ? " winner" : ""}`}>
                  {keywordToast.isWinner
                    ? `🎉 정답! 당첨되셨습니다${keywordToast.winnerRank && keywordToast.winnerCount && keywordToast.winnerCount > 1 ? ` (${keywordToast.winnerRank}/${keywordToast.winnerCount}번째)` : ""} — ${keywordToast.prizeLabel ?? keywordEvent.prizeLabel}`
                    : "😢 키워드는 맞았지만 당첨 인원이 마감됐어요."}
                </div>
              ) : keywordEvent.myEntry ? (
                <div className="game-result">이미 참여하셨어요. 결과를 확인해 보세요!</div>
              ) : null}
              <div className="game-banner-count">
                👥 {keywordEvent.entryCount}명 참여 중 · 당첨 {keywordEvent.currentWinners}/{keywordEvent.winnerCount}명
              </div>
            </div>
          )}
          {keywordEvent && keywordEvent.status === "ended" && keywordEvent.winners.length > 0 && !keywordToast && (
            <div className="game-banner ended">
              <div className="game-banner-title">
                🏆 이벤트 종료! 당첨자: {keywordEvent.winners.map((w) => w.nickname).join(", ")}
              </div>
              <div className="game-banner-prize">경품: {keywordEvent.prizeLabel}</div>
            </div>
          )}

          {/* 호스트 핀 공지 */}
          {stream.pinnedMessage && (
            <div className="chat-pinned-banner">
              <span className="chat-pinned-icon">📌</span>
              <span className="chat-pinned-text">{stream.pinnedMessage}</span>
            </div>
          )}

          <div className="chat-messages-box">
            {chats.map((c) => (
              <div key={c.id} className="chat-msg-line">
                <span className={`chat-user-nick${c.nickname === "아임모델 라이브" ? " admin-official" : ""}`}>
                  {c.nickname === "아임모델 라이브" ? "📢 아임모델 라이브" : c.nickname}
                </span>
                <span className={`chat-user-text${c.nickname === "아임모델 라이브" ? " admin-official" : ""}`}>
                  {renderChatMessage(c.message, stream.products, setPanelProduct)}
                </span>
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>

          <div className="chat-input-bar">
            {isLoggedIn ? (
              <form onSubmit={handleSendChat} style={{ display: "flex", gap: "0.5rem" }}>
                <input
                  type="text"
                  className="chat-text-input"
                  placeholder="메시지를 입력하세요..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={100}
                />
                <button type="submit" className="chat-send-btn">
                  전송
                </button>
              </form>
            ) : (
              <div className="chat-login-hint">
                <Link href={`/login?redirect=/live/${stream.id}`} style={{ color: "var(--mb-pink-500)", fontWeight: 700, textDecoration: "underline" }}>
                  로그인
                </Link>
                후 채팅에 참여하실 수 있습니다.
              </div>
            )}
          </div>
        </div>

      </div>

      {/* 슬라이드업 상품 패널 */}
      {panelProduct && (() => {
        const p = stream.products.find((x) => x.id === panelProduct.id) ?? panelProduct; // 방송 중 바뀐 가격·재고 반영
        return (
          <LiveProductSheet
            key={p.id}
            product={p}
            badges={(isActiveLiveDeal(p) || isSoldOut(p) || isLowStock(p) || (p.soldCount ?? 0) > 0) && (
              <div className="overlay-prod-badges on-light">
                {isActiveLiveDeal(p) && <span className="live-urgency-badge deal">⚡ 라이브특가{p.dealEndsAt ? ` · ${formatDealCountdown(p.dealEndsAt)}` : ""}</span>}
                {isSoldOut(p) ? <span className="live-urgency-badge soldout">품절</span>
                  : isLowStock(p) ? <span className="live-urgency-badge lowstock">🔥 품절임박 {p.stockQuantity}개</span> : null}
                {(p.soldCount ?? 0) > 0 && <span className="live-urgency-badge sold">🛒 실시간 {p.soldCount}개 판매</span>}
              </div>
            )}
            loginHref={isLoggedIn ? null : `/login?redirect=/live/${stream.id}`}
            detailHref={`/products/${p.slug}?stream_id=${stream.id}`}
            onAdd={(variantId, quantity) => handleAddToCart(p, variantId, quantity)}
            onClose={handleClosePanel}
          />
        );
      })()}

      {/* 전체 상품 목록 바텀시트 */}
      {showProductList && (
        <>
          <div className="panel-backdrop" onClick={() => setShowProductList(false)} />
          <div className="product-slide-panel product-list-panel on-light">
            <div className="panel-header">
              <div className="panel-drag-handle" />
              <button className="panel-close-btn" onClick={() => setShowProductList(false)}>✕</button>
            </div>
            <div className="panel-content">
              <div className="panel-label" style={{ marginBottom: "0.75rem" }}>
                이 방송의 상품 {stream.products.length}개
              </div>
              <div className="product-list-scroll">
                {stream.products.map((p) => (
                  <button
                    key={p.id}
                    className="product-list-row"
                    onClick={() => {
                      setShowProductList(false);
                      setPanelProduct(p);
                    }}
                  >
                    <div className="product-list-row-image">
                      {pimg(p) ? (
                        <Image unoptimized src={pimg(p)!} alt={p.name} fill sizes="48px" style={{ objectFit: "cover" }} />
                      ) : (
                        "💄"
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                      <div className="product-list-row-name">{p.name}</div>
                      <div className="product-list-row-price">
                        {p.salePrice ? (
                          <>
                            <span className="panel-sale-price" style={{ fontSize: "0.9375rem" }}>{p.salePrice.toLocaleString()}원</span>
                            <span className="panel-base-price-strike" style={{ marginLeft: "0.375rem" }}>{p.basePrice.toLocaleString()}원</span>
                          </>
                        ) : (
                          <span className="panel-sale-price" style={{ fontSize: "0.9375rem" }}>{p.basePrice.toLocaleString()}원</span>
                        )}
                      </div>
                      {(isActiveLiveDeal(p) || isSoldOut(p) || isLowStock(p) || (p.soldCount ?? 0) > 0) && (
                        <div className="overlay-prod-badges">
                          {isActiveLiveDeal(p) && <span className="live-urgency-badge deal">⚡ 라이브특가</span>}
                          {isSoldOut(p) ? (
                            <span className="live-urgency-badge soldout">품절</span>
                          ) : isLowStock(p) ? (
                            <span className="live-urgency-badge lowstock">🔥 품절임박</span>
                          ) : null}
                          {(p.soldCount ?? 0) > 0 && (
                            <span className="live-urgency-badge sold">🛒 {p.soldCount}개 판매</span>
                          )}
                        </div>
                      )}
                    </div>
                    {p.id === activeProduct?.id && <span className="product-list-row-live">LIVE 소개중</span>}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* 스타일 */}
      <style jsx global>{`
        .liveroom-root {
          min-height: 100vh;
          background: #0f172a; /* 시청룸 전용 럭셔리 다크 배경 */
          color: #f8fafc;
          padding: 2rem 1rem;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .liveroom-container {
          width: 100%;
          max-width: 1200px;
          height: 640px;
          background: rgba(30, 41, 59, 0.7);
          backdrop-filter: blur(20px);
          border: 1px solid rgba(255, 255, 255, 0.05);
          border-radius: 24px;
          display: flex;
          overflow: hidden;
          box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
        }

        .liveroom-video-pane {
          flex: 2.2;
          display: flex;
          flex-direction: column;
          border-right: 1px solid rgba(255, 255, 255, 0.05);
          background: #020617;
        }

        .video-player-wrapper {
          flex: 1;
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #000;
          overflow: hidden;
        }

        .live-video-element {
          width: 100%;
          height: 100%;
          object-fit: contain;
        }

        .live-video-fallback {
          position: relative;
          width: 100%;
          height: 100%;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #000;
        }
        .live-video-fallback-msg {
          position: relative;
          z-index: 1;
          color: rgba(255, 255, 255, 0.75);
          font-size: 0.875rem;
          font-weight: 600;
        }

        .video-overlay-top {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          padding: 1.5rem;
          background: linear-gradient(to bottom, rgba(0,0,0,0.8) 0%, transparent 100%);
          pointer-events: none;
        }

        .overlay-badge {
          font-size: 0.6875rem;
          font-weight: 800;
          padding: 0.25rem 0.5rem;
          border-radius: 9999px;
          color: #fff;
        }
        .overlay-badge.live-badge {
          background: #e11d48;
          animation: overlayPulse 2s infinite ease-in-out;
        }
        .overlay-badge.replay-badge {
          background: #3b82f6;
        }

        .overlay-viewers {
          font-size: 0.75rem;
          background: rgba(0,0,0,0.5);
          padding: 0.25rem 0.5rem;
          border-radius: 9999px;
        }

        .overlay-product-list-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.25rem;
          background: rgba(0,0,0,0.55);
          border: 1px solid rgba(255,255,255,0.2);
          color: #fff;
          font-size: 0.75rem;
          font-weight: 700;
          padding: 0.375rem 0.75rem;
          border-radius: 9999px;
          cursor: pointer;
          transition: background 0.2s;
        }
        .overlay-order-form-btn, .overlay-order-form-btn:hover {
          background: linear-gradient(135deg, #ec4899, #8b5cf6);
          border-color: transparent;
        }
        .overlay-product-list-btn:hover {
          background: rgba(0,0,0,0.75);
        }

        .overlay-stream-title {
          font-size: 1.125rem;
          font-weight: 700;
          margin-top: 0.5rem;
          text-shadow: 0 2px 4px rgba(0,0,0,0.5);
        }

        .floating-live-product-wrap {
          position: absolute;
          bottom: 1.5rem;
          left: 1.5rem;
          z-index: 10;
        }

        .featured-product-overlay-card {
          width: 320px;
          display: flex;
          align-items: center;
          gap: 0.625rem;
          padding: 0.5rem;
          border: 0;
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.96);
          color: #111827;
          font: inherit;
          text-align: left;
          cursor: pointer;
          touch-action: pan-x; /* 카드를 위로 미는 동작은 상품 창 열기로 쓴다 */
          animation: slideUpIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) both;
          box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
        }
        .featured-product-overlay-card:focus-visible { outline: 3px solid #a855f7; outline-offset: 2px; }

        .overlay-prod-image {
          width: 48px;
          height: 48px;
          flex-shrink: 0;
          border-radius: 10px;
          position: relative;
          overflow: hidden;
          background: #f3f4f6;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .overlay-prod-text { flex: 1; min-width: 0; display: grid; gap: 2px; }
        .overlay-prod-name {
          font-size: 0.8125rem;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .overlay-prod-price { display: flex; align-items: center; gap: 0.375rem; font-size: 0.9375rem; white-space: nowrap; overflow: hidden; }
        .overlay-prod-open {
          flex-shrink: 0;
          display: grid;
          justify-items: center;
          padding: 0.25rem 0.625rem;
          border-radius: 10px;
          background: #db2777;
          color: #fff;
          font-size: 0.75rem;
          font-weight: 700;
        }

        .overlay-prod-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 0.3125rem;
          margin-top: 0.375rem;
        }

        .live-urgency-badge {
          display: inline-flex;
          align-items: center;
          font-size: 0.625rem;
          font-weight: 800;
          padding: 0.125rem 0.5rem;
          border-radius: 9999px;
          white-space: nowrap;
        }
        .live-urgency-badge.deal {
          background: rgba(251, 191, 36, 0.18);
          color: #fbbf24;
          border: 1px solid rgba(251, 191, 36, 0.4);
        }
        .live-urgency-badge.lowstock {
          background: rgba(239, 68, 68, 0.18);
          color: #f87171;
          border: 1px solid rgba(239, 68, 68, 0.4);
        }
        .live-urgency-badge.soldout {
          background: rgba(255,255,255,0.1);
          color: #94a3b8;
          border: 1px solid rgba(255,255,255,0.2);
        }
        .live-urgency-badge.sold {
          background: rgba(236, 72, 153, 0.18);
          color: #f472b6;
          border: 1px solid rgba(236, 72, 153, 0.4);
        }

        /* 흰 바탕(상품 카드·상품 창·상품 목록) 위에서는 진한 글자로 */
        .featured-product-overlay-card .deal, .on-light .live-urgency-badge.deal { background: #fef3c7; color: #92400e; border-color: #fcd34d; }
        .featured-product-overlay-card .lowstock, .on-light .live-urgency-badge.lowstock { background: #fee2e2; color: #b91c1c; border-color: #fca5a5; }
        .featured-product-overlay-card .soldout, .on-light .live-urgency-badge.soldout { background: #f3f4f6; color: #4b5563; border-color: #d1d5db; }
        .on-light .live-urgency-badge.sold { background: #fce7f3; color: #be185d; border-color: #f9a8d4; }

        .chat-mention-chip {
          display: inline;
          background: none;
          border: none;
          padding: 0;
          margin: 0;
          color: var(--mb-pink-400, #f472b6);
          font-weight: 800;
          cursor: pointer;
          font: inherit;
          text-decoration: underline;
          text-underline-offset: 2px;
        }

        .floating-like-btn {
          position: absolute;
          bottom: 1.5rem;
          right: 1.5rem;
          width: 48px;
          height: 48px;
          border-radius: 50%;
          background: rgba(236, 72, 153, 0.2);
          border: 1px solid rgba(236, 72, 153, 0.4);
          font-size: 1.5rem;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          backdrop-filter: blur(4px);
          transition: transform 0.1s;
          z-index: 10;
        }
        .floating-like-btn:active {
          transform: scale(0.9);
        }

        /* 하트 파티클 */
        .hearts-container {
          position: absolute;
          bottom: 1.5rem;
          right: 0.5rem;
          width: 120px;
          height: 380px;
          pointer-events: none;
          overflow: hidden;
          z-index: 9;
        }

        .popping-heart {
          position: absolute;
          bottom: 0;
          animation: heartFloatUp 2s ease-out forwards;
          opacity: 0;
        }

        .stream-detail-info {
          padding: 1.25rem 1.5rem;
          background: #0f172a;
          display: flex;
          gap: 1rem;
          align-items: center;
        }

        .stream-streamer-avatar {
          width: 40px;
          height: 40px;
          border-radius: 50%;
          background: #334155;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 1.5rem;
        }

        .streamer-name {
          font-weight: 700;
          color: #f1f5f9;
        }

        .stream-description {
          font-size: 0.8125rem;
          color: #94a3b8;
          margin-top: 2px;
        }

        /* 오른쪽: 채팅 패널 */
        .liveroom-chat-pane {
          flex: 1;
          display: flex;
          flex-direction: column;
          background: rgba(15, 23, 42, 0.6);
        }

        .chat-header {
          padding: 1rem 1.5rem;
          border-bottom: 1px solid rgba(255, 255, 255, 0.05);
        }
        .chat-header h3 {
          font-size: 0.9375rem;
          font-weight: 700;
          color: #e2e8f0;
        }

        .chat-pinned-banner {
          display: flex;
          align-items: flex-start;
          gap: 0.5rem;
          margin: 0.75rem 1.5rem 0;
          padding: 0.625rem 0.875rem;
          background: rgba(236, 72, 153, 0.1);
          border: 1px solid rgba(236, 72, 153, 0.25);
          border-radius: 10px;
        }
        .chat-pinned-icon {
          flex-shrink: 0;
          font-size: 0.875rem;
        }
        .chat-pinned-text {
          font-size: 0.8125rem;
          font-weight: 600;
          color: #fbcfe8;
          line-height: 1.4;
          word-break: break-word;
        }

        .game-banner {
          margin: 0.75rem 1.5rem 0;
          padding: 0.875rem 1rem;
          background: linear-gradient(135deg, rgba(219, 39, 119, 0.18) 0%, rgba(124, 58, 237, 0.18) 100%);
          border: 1px solid rgba(236, 72, 153, 0.35);
          border-radius: 12px;
        }
        .game-banner.ended {
          background: rgba(255,255,255,0.04);
          border-color: rgba(255,255,255,0.12);
        }
        .game-banner-title {
          font-size: 0.875rem;
          font-weight: 800;
          color: #fff;
        }
        .game-banner-prize {
          font-size: 0.75rem;
          color: #fbcfe8;
          margin-top: 0.25rem;
        }
        .game-banner-count {
          font-size: 0.6875rem;
          color: #94a3b8;
          margin-top: 0.5rem;
        }
        .rps-count {
          font-size: 2rem;
          font-weight: 800;
          line-height: 1;
          text-align: center;
          color: #f472b6;
          margin-top: 0.5rem;
        }
        .rps-picks {
          display: flex;
          gap: 0.5rem;
          margin-top: 0.625rem;
        }
        .rps-pick {
          flex: 1;
          padding: 0.625rem 0;
          background: rgba(0,0,0,0.3);
          border: 1px solid rgba(255,255,255,0.25);
          border-radius: 12px;
          color: #fff;
          font-size: 0.75rem;
          font-weight: 700;
          cursor: pointer;
        }
        .rps-pick span {
          display: block;
          font-size: 1.75rem;
          line-height: 1.3;
        }
        .rps-pick:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }
        .game-result {
          margin-top: 0.625rem;
          font-size: 0.8125rem;
          font-weight: 700;
          color: #e2e8f0;
        }
        .game-result.winner {
          color: #fbbf24;
        }

        .chat-messages-box {
          flex: 1;
          padding: 1rem 1.5rem;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 0.75rem;
        }

        .chat-msg-line {
          font-size: 0.8125rem;
          line-height: 1.5;
          word-break: break-all;
        }

         .chat-user-nick {
          font-weight: 700;
          color: #cbd5e1;
          margin-right: 6px;
          background: rgba(255,255,255,0.05);
          padding: 2px 6px;
          border-radius: 4px;
        }
        .chat-user-nick.admin-official {
          color: #ec4899 !important; /* var(--mb-pink-500) */
          background: rgba(236, 72, 153, 0.15) !important;
          border: 1px solid rgba(236, 72, 153, 0.3);
          font-weight: 900;
        }

        .chat-user-text {
          color: #f1f5f9;
        }
        .chat-user-text.admin-official {
          color: #fbcfe8 !important; /* var(--mb-pink-100) / pink-200 */
          font-weight: 700;
        }

        .chat-input-bar {
          padding: 1rem 1.5rem;
          border-top: 1px solid rgba(255, 255, 255, 0.05);
          background: rgba(15, 23, 42, 0.8);
        }

        .chat-text-input {
          flex: 1;
          background: #1e293b;
          border: 1px solid rgba(255, 255, 255, 0.1);
          border-radius: 8px;
          padding: 0.5rem 0.75rem;
          color: #fff;
          font-size: 0.8125rem;
        }
        .chat-text-input:focus {
          outline: none;
          border-color: var(--mb-pink-500);
        }

        .chat-send-btn {
          background: linear-gradient(135deg, #ec4899 0%, #a855f7 100%);
          border: none;
          color: #fff;
          padding: 0.5rem 1rem;
          border-radius: 8px;
          font-size: 0.8125rem;
          font-weight: 700;
          cursor: pointer;
        }

        .chat-login-hint {
          text-align: center;
          font-size: 0.75rem;
          color: #94a3b8;
          padding: 0.25rem 0;
        }

        @keyframes heartFloatUp {
          0% {
            transform: translateY(0) scale(0.5);
            opacity: 0;
          }
          10% {
            opacity: 0.9;
          }
          90% {
            opacity: 0.8;
          }
          100% {
            transform: translateY(-350px) scale(1.2);
            opacity: 0;
          }
        }

        @keyframes overlayPulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.05); }
        }

        @keyframes slideUpIn {
          from { transform: translateY(20px); opacity: 0; }
          to { transform: translateY(0); opacity: 1; }
        }

        /* ── 슬라이드업 패널 ─────────────────────────────────── */
        .panel-backdrop {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.6);
          z-index: 200;
          backdrop-filter: blur(2px);
        }
        .product-slide-panel {
          position: fixed;
          bottom: 0;
          left: 0;
          right: 0;
          max-height: 78vh;
          background: #fff;
          color: #111827;
          border-radius: 24px 24px 0 0;
          z-index: 201;
          box-shadow: 0 -10px 60px rgba(0, 0, 0, 0.6);
          animation: slideUpPanel 0.32s cubic-bezier(0.32, 0.72, 0, 1);
          overflow-y: auto;
          padding-bottom: env(safe-area-inset-bottom, 1.5rem);
        }
        @keyframes slideUpPanel {
          from { transform: translateY(100%); opacity: 0; }
          to   { transform: translateY(0);   opacity: 1; }
        }
        .panel-header {
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 1rem 1.5rem 0.5rem;
          position: relative;
        }
        .panel-drag-handle {
          width: 40px;
          height: 4px;
          border-radius: 9999px;
          background: #d1d5db;
        }
        .panel-close-btn {
          position: absolute;
          right: 1.25rem;
          top: 0.75rem;
          background: #f3f4f6;
          border: none;
          color: #374151;
          width: 36px;
          height: 36px;
          border-radius: 50%;
          cursor: pointer;
          font-size: 0.75rem;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: background 0.15s;
        }
        .panel-close-btn:hover { background: #e5e7eb; }

        .panel-content {
          padding: 1rem 1.5rem 2rem;
        }
        .panel-label {
          font-size: 0.6875rem;
          color: #db2777;
          font-weight: 700;
          letter-spacing: 0.05em;
          text-transform: uppercase;
          margin-bottom: 0.25rem;
        }
        .panel-sale-price {
          font-size: 1.25rem;
          font-weight: 900;
          color: #db2777;
        }
        .panel-base-price-strike {
          font-size: 0.8125rem;
          color: #6b7280;
          text-decoration: line-through;
        }

        /* 전체 상품 목록 바텀시트 */
        .product-list-panel {
          max-height: 82vh;
          display: flex;
          flex-direction: column;
        }
        .product-list-scroll {
          display: flex;
          flex-direction: column;
          gap: 0.625rem;
          overflow-y: auto;
        }
        .product-list-row {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          width: 100%;
          background: #fff;
          border: 1px solid #e5e7eb;
          border-radius: 12px;
          padding: 0.75rem;
          cursor: pointer;
          text-align: left;
          font: inherit;
          color: inherit;
          transition: background 0.15s;
        }
        .product-list-row:hover {
          background: #fdf2f8;
        }
        .product-list-row-image {
          position: relative;
          width: 48px;
          height: 48px;
          border-radius: 10px;
          overflow: hidden;
          background: #f3f4f6;
          flex-shrink: 0;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .product-list-row-name {
          font-size: 0.8125rem;
          font-weight: 700;
          color: #111827;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .product-list-row-live {
          flex-shrink: 0;
          font-size: 0.625rem;
          font-weight: 800;
          color: #db2777;
          background: rgba(219,39,119,0.15);
          border: 1px solid rgba(219,39,119,0.35);
          padding: 0.1875rem 0.5rem;
          border-radius: 9999px;
          white-space: nowrap;
        }
        /* ── 채팅창 상단 토스트 ─────────────────────────────────── */
        .cart-toast-container {
          position: absolute;
          top: 0;
          left: 0;
          right: 0;
          z-index: 50;
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 0.5rem 0.75rem 0;
          pointer-events: none;
        }
        .cart-toast-item {
          background: linear-gradient(135deg, #7c3aed 0%, #db2777 100%);
          color: #fff;
          padding: 0.5rem 0.875rem;
          border-radius: 9999px;
          font-size: 0.75rem;
          font-weight: 600;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          box-shadow: 0 4px 15px rgba(124, 58, 237, 0.4);
          animation: toastIn 0.3s ease-out, toastOut 0.4s ease-in 3.1s forwards;
        }
        @keyframes toastIn {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes toastOut {
          from { opacity: 1; transform: translateY(0); }
          to   { opacity: 0; transform: translateY(-8px); }
        }

        @media (max-width: 768px) {
          /* ── 모바일 전용 레이아웃: 비디오 sticky 고정 + 채팅 독립 스크롤 ── */

          .liveroom-root {
            padding: 0;
            min-height: 100dvh;
            align-items: flex-start;
          }

          .liveroom-container {
            flex-direction: column;
            /* 사이트 헤더(64px+테두리 1px) 제외 → 영상+채팅 입력창이 스크롤 없이 한 화면에 */
            height: calc(100dvh - 65px - env(safe-area-inset-top, 0px));
            max-height: none;
            border-radius: 0;
            overflow: hidden;
          }

          /* 비디오 패널: sticky로 상단 고정 */
          .liveroom-video-pane {
            flex: none;
            border-right: none;
            border-bottom: 1px solid rgba(255, 255, 255, 0.06);
            position: sticky;
            top: 0;
            z-index: 10;
            /* 영상 높이를 화면의 42%로 제한 */
            height: 42dvh;
            min-height: 200px;
            max-height: 280px;
          }
          /* ── 세로(9:16) 방송: 유튜브 라이브처럼 영상 전체화면 + 채팅을 영상 위에 겹침 ── */
          .liveroom-root.portrait .liveroom-container {
            position: relative;
          }
          .liveroom-root.portrait .liveroom-video-pane {
            position: absolute;
            inset: 0;
            height: auto;
            max-height: none;
            border-bottom: none;
            z-index: 1;
          }
          .liveroom-root.portrait .live-video-element {
            object-fit: cover;
          }
          .liveroom-root.portrait .overlay-stream-title {
            max-width: 60%;
          }
          /* 스트리머 정보줄은 숨기고 주문서 버튼만: 오른쪽 아래, 전송 버튼 바로 위 (그 위에 하트) */
          .liveroom-root.portrait .stream-detail-info {
            position: absolute;
            bottom: 4rem;
            right: 0.75rem;
            padding: 0;
            background: transparent;
            border: none;
            z-index: 15;
          }
          .liveroom-root.portrait .stream-detail-info > :not(a) {
            display: none;
          }
          .liveroom-root.portrait .liveroom-chat-pane {
            /* 키보드 대응 JS(visualViewport)가 넣는 인라인 height/top 무시 — 크롬 주소창이 숨겨질 때마다
               채팅이 화면 전체로 늘어나 위로 튀던(떴다 안떴다) 문제 */
            height: auto !important;
            top: auto !important;
            position: absolute !important;
            left: 0;
            right: 0;
            bottom: 0;
            z-index: 2;
            background: linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.55) 100%);
            pointer-events: none;
          }
          .liveroom-root.portrait .liveroom-chat-pane > * {
            pointer-events: auto;
          }
          .liveroom-root.portrait .chat-header {
            display: none;
          }
          .liveroom-root.portrait .chat-messages-box {
            /* 댓글 4줄 + 위쪽 흐림 여백, 오른쪽은 주문서·하트 버튼 자리 비움 */
            flex: none;
            height: 9.25rem;
            gap: 0.375rem;
            margin-right: 7.5rem;
            padding-top: 0.25rem;
            padding-bottom: 0.25rem;
            -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 15%);
            mask-image: linear-gradient(to bottom, transparent 0%, #000 15%);
          }
          /* 댓글이 적을 때도 입력창 바로 위부터 쌓이게 (스크롤은 유지) */
          .liveroom-root.portrait .chat-messages-box > :first-child {
            margin-top: auto;
          }
          .liveroom-root.portrait .chat-msg-line {
            text-shadow: 0 1px 3px rgba(0,0,0,0.9);
          }
          .liveroom-root.portrait .chat-user-nick {
            background: rgba(0,0,0,0.35);
          }
          .liveroom-root.portrait .chat-input-bar {
            background: transparent;
            border-top: none;
          }
          .liveroom-root.portrait .chat-text-input {
            background: rgba(0,0,0,0.45);
            border-color: rgba(255,255,255,0.25);
            border-radius: 9999px;
            padding: 0.5rem 1rem;
          }
          .liveroom-root.portrait .floating-like-btn {
            bottom: 7rem;
            z-index: 3;
          }
          /* 상품 카드는 주문서 버튼 위로, 고정 공지(2줄까지)가 있으면 공지 위로 */
          .liveroom-root.portrait .floating-live-product-wrap {
            bottom: 13.5rem;
          }
          .liveroom-root.portrait:has(.chat-pinned-banner) .floating-live-product-wrap {
            bottom: 17rem;
          }
          /* 소리켜기는 제목 아래: 하단은 공지·게임 배너가 늘어나며 덮어서 못 누름 */
          .liveroom-root.portrait .unmute-overlay-btn {
            top: 5rem;
            bottom: auto;
          }
          /* 모바일: 상단 배지·제목을 작게, 제목은 한 줄로 */
          .video-overlay-top {
            padding: 0.75rem;
          }
          .overlay-stream-title {
            font-size: 0.8125rem;
            margin-top: 0.375rem;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          /* 비디오 래퍼는 남은 공간 모두 차지 (stream-detail-info 제외) */
          .liveroom-video-pane .video-player-wrapper {
            flex: 1;
            min-height: 0;
          }

          /* 스트리머 정보: 컴팩트하게 */
          .stream-detail-info {
            padding: 0.5rem 1rem;
            flex-shrink: 0;
          }
          .stream-streamer-avatar {
            width: 30px;
            height: 30px;
            font-size: 1.1rem;
          }
          .streamer-name {
            font-size: 0.8125rem;
          }
          .stream-description {
            font-size: 0.75rem;
            margin-top: 1px;
            display: -webkit-box;
            -webkit-line-clamp: 1;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }

          /* 채팅 패널: 남은 전체 높이 사용, 내부 스크롤 */
          .liveroom-chat-pane {
            flex: 1;
            min-height: 0;
            display: flex;
            flex-direction: column;
            overflow: hidden;
          }

          /* 채팅 메시지 영역: flex로 남은 공간 채움 */
          .chat-messages-box {
            flex: 1;
            height: auto;
            min-height: 0;
            overflow-y: auto;
            -webkit-overflow-scrolling: touch;
            padding: 0.75rem 1rem;
          }

          /* 채팅 입력란: 패널 하단에 sticky */
          .chat-input-bar {
            flex-shrink: 0;
            position: sticky;
            bottom: 0;
            padding: 0.625rem 0.875rem;
            padding-bottom: max(0.625rem, env(safe-area-inset-bottom));
            z-index: 20;
          }

          /* 채팅 헤더: 컴팩트 */
          .chat-header {
            padding: 0.625rem 1rem;
            flex-shrink: 0;
          }
          .chat-header h3 {
            font-size: 0.8125rem;
          }

          /* 상품 오버레이: 모바일 전체 너비 */
          .floating-live-product-wrap {
            width: calc(100% - 4.75rem);
            left: 0.75rem;
            bottom: 0.75rem;
          }
          .featured-product-overlay-card {
            width: 100%;
          }

          /* 좋아요 버튼: 비디오 영역 내 위치 조정 */
          .floating-like-btn {
            bottom: 0.75rem;
            right: 0.75rem;
            width: 40px;
            height: 40px;
            font-size: 1.25rem;
          }
        }

        /* 음소거 해제 오버레이 버튼 */
        /* 영상 가리지 않게 하단 중앙 작은 알약 (기본 컨트롤바 위) */
        .unmute-overlay-btn {
          position: absolute;
          bottom: 56px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(15, 23, 42, 0.7);
          border: 1px solid rgba(255, 255, 255, 0.2);
          color: #fff;
          padding: 0.375rem 0.875rem;
          border-radius: 9999px;
          display: flex;
          align-items: center;
          gap: 0.375rem;
          cursor: pointer;
          z-index: 10;
          white-space: nowrap;
          animation: pulseUnmute 2s infinite ease-in-out;
        }
        .unmute-overlay-btn:hover {
          background: rgba(15, 23, 42, 0.9);
        }
        .unmute-icon {
          font-size: 0.9rem;
        }
        .unmute-text {
          font-size: 0.75rem;
          font-weight: 700;
          letter-spacing: -0.01em;
        }
        @keyframes pulseUnmute {
          0%, 100% {
            box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
          }
          50% {
            box-shadow: 0 10px 35px rgba(219, 39, 119, 0.4);
            border-color: rgba(219, 39, 119, 0.6);
          }
        }
      `}</style>
    </div>
  );
}

// 헬퍼: 첫 번째 이미지 URL 반환
function pimg(prod: Product) {
  const imgs = prod.images ?? [];
  return imgs[0]?.url ?? null;
}

// 헬퍼: 재고/판매량/라이브특가 뱃지 계산
function isLowStock(prod: Product) {
  return typeof prod.stockQuantity === "number" && prod.stockQuantity > 0 && prod.stockQuantity <= LOW_STOCK_THRESHOLD;
}
function isSoldOut(prod: Product) {
  return typeof prod.stockQuantity === "number" && prod.stockQuantity <= 0;
}
function isActiveLiveDeal(prod: Product) {
  if (!prod.isLiveDeal) return false;
  if (!prod.dealEndsAt) return true;
  return new Date(prod.dealEndsAt).getTime() > Date.now();
}
function formatDealCountdown(dealEndsAt: string): string {
  const diff = new Date(dealEndsAt).getTime() - Date.now();
  if (diff <= 0) return "마감";
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}분 남음`;
  const hours = Math.floor(mins / 60);
  return `${hours}시간 ${mins % 60}분 남음`;
}

// 헬퍼: 채팅 메시지에서 "#상품명" 언급을 클릭 가능한 하이라이트로 변환
function renderChatMessage(text: string, products: Product[], onMention: (p: Product) => void) {
  if (products.length === 0) return text;
  const names = products.map((p) => p.name).sort((a, b) => b.length - a.length);
  const pattern = new RegExp(`#(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  const parts = text.split(pattern);
  if (parts.length === 1) return text;

  return parts.map((part, i) => {
    const prod = products.find((p) => p.name === part);
    if (prod) {
      return (
        <button
          key={i}
          type="button"
          className="chat-mention-chip"
          onClick={() => onMention(prod)}
        >
          #{part}
        </button>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

function getEmbedUrl(url: string): { type: "youtube" | "vimeo" | "direct"; url: string } {
  if (!url) return { type: "direct", url: "" };

  const ytMatch = url.match(/(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?|live)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i);
  if (ytMatch && ytMatch[1]) {
    return { type: "youtube", url: `https://www.youtube.com/embed/${ytMatch[1]}` };
  }

  const vimeoMatch = url.match(/(?:vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)/i);
  if (vimeoMatch && vimeoMatch[1]) {
    return { type: "vimeo", url: `https://player.vimeo.com/video/${vimeoMatch[1]}` };
  }

  return { type: "direct", url };
}
