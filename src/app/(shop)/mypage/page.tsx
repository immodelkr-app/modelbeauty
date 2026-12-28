"use client";

// ============================================================
// /mypage — 마이페이지 홈 (프로필 요약 + 최근 주문)
// ============================================================

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useAuthStore } from "@/store/auth.store";
import { useWishlistStore } from "@/store/wishlist.store";
import OrderCard from "@/components/mypage/OrderCard";
import type { OrderStatus } from "@/types";
import { crewMonth, monthKey } from "@/lib/crew-month";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  isBiometricBridgeAvailable,
  checkBiometricAvailability,
  enrollBiometricLogin,
  clearBiometricCredential,
} from "@/lib/device/biometricBridge";

// 지문 로그인 설정 카드 (앱 웹뷰에서만 노출)
function BiometricLoginCard() {
  const [visible, setVisible] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!isBiometricBridgeAvailable()) return;
    setVisible(true);
    setEnabled(checkBiometricAvailability().credentialSaved);
  }, []);

  if (!visible) return null;

  const handleToggle = async () => {
    setLoading(true);
    setMessage("");
    try {
      if (enabled) {
        clearBiometricCredential();
        setEnabled(false);
        return;
      }
      const supabase = createSupabaseBrowserClient();
      const { data } = await supabase.auth.getSession();
      const refreshToken = data.session?.refresh_token;
      if (!refreshToken) {
        setMessage("로그인 정보를 확인할 수 없습니다. 다시 로그인 후 시도해주세요.");
        return;
      }
      const result = await enrollBiometricLogin(refreshToken);
      if (result.success) {
        setEnabled(true);
      } else {
        setMessage("지문 등록에 실패했습니다. 다시 시도해주세요.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      background: "#fff",
      borderRadius: "20px",
      padding: "1.5rem",
      boxShadow: "0 4px 20px rgba(0, 0, 0, 0.05)",
      border: "1px solid var(--mb-gray-100)",
      marginBottom: "2rem",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
        <h2 style={{ fontSize: "1.0625rem", fontWeight: 800, color: "var(--mb-gray-900)", margin: 0 }}>
          👆 지문 로그인
        </h2>
        <input
          type="checkbox"
          checked={enabled}
          disabled={loading}
          onChange={handleToggle}
          style={{ width: "18px", height: "18px", accentColor: "var(--mb-pink-500)", cursor: loading ? "default" : "pointer" }}
        />
      </div>
      <p style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", margin: 0 }}>
        {enabled
          ? "이 기기에서 지문으로 로그인할 수 있어요."
          : "이 기기에 지문 로그인을 등록하면 다음부터 비밀번호 없이 로그인할 수 있어요."}
      </p>
      {message && <p style={{ color: "#ef4444", fontSize: "0.8125rem", marginTop: "0.5rem" }}>{message}</p>}
    </div>
  );
}

interface RecentOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalAmount: number;
  createdAt: string;
  itemCount: number;
  firstItem: {
    productName: string;
    variantInfo: Record<string, string> | null;
    quantity: number;
    imageUrl: string | null;
    slug: string | null;
  } | null;
  shippingInfo?: {
    carrierName: string;
    trackingNumber: string;
    shippedAt: string;
    deliveredAt: string | null;
  } | null;
}

export default function MypagePage() {
  const { masterUser, setMasterUser } = useAuthStore();
  const { items: wishlistItems } = useWishlistStore();
  const [recentOrders, setRecentOrders] = useState<RecentOrder[]>([]);
  const [orderCount, setOrderCount] = useState(0);
  const [isLoadingOrders, setIsLoadingOrders] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  // 멤버십 등급
  const [membershipInfo, setMembershipInfo] = useState<{
    currentTier: { id: string; name: string; badge_emoji: string; discount_rate: number; min_amount: number };
    nextTier: { id: string; name: string; badge_emoji: string; min_amount: number } | null;
    totalPurchasedLast6m: number;
    amountToNextTier: number;
    isLocked: boolean;
  } | null>(null);

  // 주소 수정 상태
  const [isEditingAddress, setIsEditingAddress] = useState(false);
  const [addressState, setAddressState] = useState({
    recipient: masterUser?.shipping_recipient ?? masterUser?.name ?? "",
    phone: masterUser?.shipping_phone ?? masterUser?.phoneNumber ?? "",
    zipcode: masterUser?.shipping_zipcode ?? "",
    address: masterUser?.shipping_address ?? "",
    detail: masterUser?.shipping_detail ?? "",
  });
  const [addressError, setAddressError] = useState("");
  const [isSavingAddress, setIsSavingAddress] = useState(false);

  // 프로필(생년월일/성별/마케팅 동의) 수정 상태
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileState, setProfileState] = useState({
    birthYear: "", birthMonth: "", birthDay: "",
    gender: "" as "" | "male" | "female" | "other",
    marketingEmail: false, marketingSms: false,
    snsYoutube: "", snsInstagram: "", snsBlogUrl: "",
  });

  // 등급 안내 팝업 상태
  const [isGradeInfoOpen, setIsGradeInfoOpen] = useState(false);

  // 회원 탈퇴(계정 삭제) 상태 변수
  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);
  const [withdrawAgree, setWithdrawAgree] = useState(false);

  const formatPhone = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 11);
    if (d.length <= 3) return d;
    if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
    return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  };

  // 1. masterUser 로드 시 기본 주소 상태 셋업 (수정 중이 아닐 때만)
  useEffect(() => {
    if (masterUser && !isEditingAddress) {
      setAddressState({
        recipient: masterUser.shipping_recipient ?? masterUser.name ?? "",
        phone: masterUser.shipping_phone ?? masterUser.phoneNumber ?? "",
        zipcode: masterUser.shipping_zipcode ?? "",
        address: masterUser.shipping_address ?? "",
        detail: masterUser.shipping_detail ?? "",
      });
    }
  }, [masterUser, isEditingAddress]);

  // 2. 멤버십 등급 조회 (최초 1회 실행)
  useEffect(() => {
    if (masterUser) {
      fetch("/api/membership")
        .then((r) => r.json())
        .then((res) => { if (res.success) setMembershipInfo(res.data); })
        .catch(() => {});
    }
  }, [masterUser ? masterUser.masterUserId : null]);

  // 크루로 연결된 계정이면 "크루 홈" 버튼 노출
  const [crewNickname, setCrewNickname] = useState<string | null>(null);
  const [crewSales, setCrewSales] = useState<ReturnType<typeof crewMonth>[]>([]);
  useEffect(() => {
    if (!masterUser) return;
    fetch("/api/crew/me")
      .then((r) => r.json())
      .then(async (res) => {
        if (!res.success || !res.data) return setCrewNickname(null);
        setCrewNickname(res.data.nickname);
        const sales = await (await fetch("/api/crew/broadcasts")).json();
        if (sales.success) setCrewSales([0, 1].map((ago) => crewMonth(sales.data.broadcasts, monthKey(ago), sales.data.adjustments, sales.data.closings)));
      })
      .catch(() => {});
  }, [masterUser ? masterUser.masterUserId : null]); // eslint-disable-line react-hooks/exhaustive-deps

  // 3. 프로필(생년월일/성별/마케팅 동의) 조회
  useEffect(() => {
    if (!masterUser) return;
    fetch("/api/mypage/profile")
      .then((r) => r.json())
      .then((res) => {
        if (!res.success) return;
        const [y, m, d] = (res.data.birthDate ?? "").split("-");
        setProfileState({
          birthYear: y ?? "",
          birthMonth: m ?? "",
          birthDay: d ?? "",
          gender: res.data.gender ?? "",
          marketingEmail: !!res.data.marketingEmail,
          marketingSms: !!res.data.marketingSms,
          snsYoutube: res.data.snsYoutube ?? "",
          snsInstagram: res.data.snsInstagram ?? "",
          snsBlogUrl: res.data.snsBlogUrl ?? "",
        });
      })
      .catch(() => {});
  }, [masterUser ? masterUser.masterUserId : null]);

  // 우편번호 검색: 앱 웹뷰에서 daum.Postcode의 .open()(window.open 팝업)이
  // 안드로이드 WebView의 onCreateWindow 처리와 충돌해 진행되지 않는 문제가 있어
  // 새 창을 띄우지 않는 .embed() 방식으로 페이지 내 모달에 직접 그린다.
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const postcodeContainerRef = useRef<HTMLDivElement>(null);

  const handleAddressSearch = () => {
    const scriptId = "daum-postcode-script";
    const existingScript = document.getElementById(scriptId);

    if (!existingScript) {
      const script = document.createElement("script");
      script.id = scriptId;
      script.src = "//t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
      script.async = true;
      script.onload = () => setIsPostcodeOpen(true);
      document.head.appendChild(script);
    } else {
      setIsPostcodeOpen(true);
    }
  };

  useEffect(() => {
    if (!isPostcodeOpen || !postcodeContainerRef.current || !(window as any).daum?.Postcode) return;
    postcodeContainerRef.current.innerHTML = "";
    new (window as any).daum.Postcode({
      oncomplete: (data: any) => {
        let fullAddress = data.address;
        let extraAddress = "";
        if (data.addressType === "R") {
          if (data.bname !== "") extraAddress += data.bname;
          if (data.buildingName !== "") extraAddress += (extraAddress !== "" ? `, ${data.buildingName}` : data.buildingName);
          fullAddress += (extraAddress !== "" ? ` (${extraAddress})` : "");
        }
        setAddressState((prev) => ({
          ...prev,
          address: fullAddress,
          zipcode: data.zonecode,
        }));
        setIsPostcodeOpen(false);
      },
      width: "100%",
      height: "100%",
    }).embed(postcodeContainerRef.current);
  }, [isPostcodeOpen]);

  const handleAddressSave = async () => {
    if (!addressState.recipient.trim()) {
      setAddressError("수령인은 필수 입력 항목입니다.");
      return;
    }
    if (!addressState.phone.trim()) {
      setAddressError("연락처는 필수 입력 항목입니다.");
      return;
    }
    if (!addressState.zipcode.trim() || !addressState.address.trim()) {
      setAddressError("주소는 필수 입력 항목입니다.");
      return;
    }

    setIsSavingAddress(true);
    setAddressError("");

    try {
      const res = await fetch("/api/auth/sync", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          masterUserId: masterUser?.masterUserId,
          shipping_recipient: addressState.recipient,
          shipping_phone: addressState.phone.replace(/-/g, ""),
          shipping_zipcode: addressState.zipcode,
          shipping_address: addressState.address,
          shipping_detail: addressState.detail,
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        if (masterUser) {
          setMasterUser({
            ...masterUser,
            shipping_zipcode: updated.shipping_zipcode,
            shipping_address: updated.shipping_address,
            shipping_detail: updated.shipping_detail,
            shipping_recipient: updated.shipping_recipient,
            shipping_phone: updated.shipping_phone,
          });
        }
        setIsEditingAddress(false);
      } else {
        setAddressError("주소 저장에 실패했습니다.");
      }
    } catch {
      setAddressError("네트워크 오류가 발생했습니다.");
    } finally {
      setIsSavingAddress(false);
    }
  };

  const handleSaveProfile = async () => {
    const { birthYear, birthMonth, birthDay, gender, marketingEmail, marketingSms, snsYoutube, snsInstagram, snsBlogUrl } = profileState;

    if ((birthYear || birthMonth || birthDay) && !(birthYear && birthMonth && birthDay)) {
      setProfileError("생년월일은 년/월/일을 모두 선택해 주세요.");
      return;
    }

    const birthDate = birthYear && birthMonth && birthDay
      ? `${birthYear}-${birthMonth.padStart(2, "0")}-${birthDay.padStart(2, "0")}`
      : null;

    setIsSavingProfile(true);
    setProfileError("");
    try {
      const res = await fetch("/api/mypage/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          birthDate, gender: gender || null, marketingEmail, marketingSms,
          snsYoutube: snsYoutube.trim(), snsInstagram: snsInstagram.trim(), snsBlogUrl: snsBlogUrl.trim(),
        }),
      });
      const data = await res.json();
      if (data.success) {
        setIsEditingProfile(false);
      } else {
        setProfileError(data.error ?? "저장에 실패했습니다.");
      }
    } catch {
      setProfileError("네트워크 오류가 발생했습니다.");
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleStartEditAddress = () => {
    if (masterUser) {
      setAddressState({
        recipient: masterUser.shipping_recipient ?? masterUser.name ?? "",
        phone: masterUser.shipping_phone ?? masterUser.phoneNumber ?? "",
        zipcode: masterUser.shipping_zipcode ?? "",
        address: masterUser.shipping_address ?? "",
        detail: masterUser.shipping_detail ?? "",
      });
    }
    setAddressError("");
    setIsEditingAddress(true);
  };

  useEffect(() => {
    fetch("/api/mypage/orders?page=1")
      .then((r) => r.json())
      .then(({ data }) => {
        setRecentOrders((data?.orders ?? []).slice(0, 3));
        setOrderCount(data?.total ?? 0);
      })
      .catch(() => {})
      .finally(() => setIsLoadingOrders(false));
  }, []);

  const handleLogout = async () => {
    if (confirm("로그아웃 하시겠습니까?")) {
      setIsLoggingOut(true);
      try {
        const res = await fetch("/api/auth/logout", { method: "POST" });
        if (res.ok) {
          setMasterUser(null);
          window.location.href = "/";
        }
      } catch {
        alert("로그아웃 중 오류가 발생했습니다.");
      } finally {
        setIsLoggingOut(false);
      }
    }
  };

  const handleWithdraw = async () => {
    if (!withdrawAgree) {
      alert("탈퇴 유의사항을 확인하고 동의 체크박스에 동의해 주세요.");
      return;
    }

    setIsWithdrawing(true);
    try {
      const res = await fetch("/api/auth/withdraw", { method: "POST" });
      const data = await res.json();
      
      if (res.ok && data.success) {
        alert("회원 탈퇴가 완료되었습니다. 이용해 주셔서 감사합니다.");
        setMasterUser(null);
        window.location.href = "/";
      } else {
        alert(data.error || "회원 탈퇴 처리 중 오류가 발생했습니다. 고객센터로 문의 바랍니다.");
      }
    } catch (e) {
      console.error(e);
      alert("네트워크 통신 오류가 발생했습니다. 다시 시도해 주세요.");
    } finally {
      setIsWithdrawing(false);
      setIsWithdrawOpen(false);
    }
  };

  const points = masterUser?.integratedPoints ?? 0;

  const SUMMARY = [
    {
      href: "/mypage/orders",
      icon: "📦",
      value: orderCount,
      label: "주문 내역",
      suffix: "건",
    },
    {
      href: "/mypage/points",
      icon: "✨",
      value: points.toLocaleString("ko-KR"),
      label: "보유 포인트",
      suffix: "P",
    },
    {
      href: "/mypage/wishlist",
      icon: "❤️",
      value: wishlistItems.length,
      label: "위시리스트",
      suffix: "개",
    },
    {
      href: "/cart",
      icon: "🛒",
      value: "장바구니",
      label: "쇼핑 계속하기",
      suffix: "",
    },
  ];

  return (
    <>
      {/* 배송지 누락 연동 회원 경고 배너 */}
      {masterUser && (!masterUser.shipping_address || !masterUser.shipping_zipcode) && (
        <div style={{
          background: "linear-gradient(135deg, #fdf2f8, #fce7f3)",
          border: "1px solid #fbcfe8",
          borderRadius: "16px",
          padding: "1.25rem",
          marginBottom: "1.5rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.75rem",
          boxShadow: "0 4px 12px rgba(219, 39, 119, 0.05)"
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
            <span style={{ fontSize: "1.5rem" }}>⚠️</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: "0.9375rem", color: "#9d174d" }}>배송 정보 기입 필요</div>
              <div style={{ fontSize: "0.8125rem", color: "#be185d", marginTop: 2 }}>
                아임모델 라이브 쇼핑몰에서 상품을 주문하시려면 배송지 주소와 연락처 정보가 필수적입니다.
              </div>
            </div>
          </div>
          <button
            onClick={() => {
              handleStartEditAddress();
              setTimeout(() => {
                document.getElementById("address-card-section")?.scrollIntoView({ behavior: "smooth" });
              }, 100);
            }}
            style={{
              width: "100%",
              background: "var(--mb-pink-500)",
              color: "#fff",
              border: "none",
              borderRadius: "8px",
              padding: "0.625rem 1rem",
              fontSize: "0.8125rem",
              fontWeight: 700,
              cursor: "pointer",
              transition: "all 0.2s",
              boxShadow: "0 2px 6px rgba(236, 72, 153, 0.3)"
            }}
          >
            지금 배송지 주소 등록하기 ➔
          </button>
        </div>
      )}

      {/* 회원 탈퇴(계정 삭제) 비동기 제출 핸들러 */}
      {async () => {}} {/* 타입 인터페이스용 구조 주입 대비 */}

      {crewNickname && (
        <Link
          href="/crew"
          style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", margin: "0 0 0.5rem", padding: "1rem 1.25rem", borderRadius: 14, background: "linear-gradient(135deg, #111827, #374151)", color: "#fff", textDecoration: "none" }}
        >
          <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ fontSize: "0.8rem", opacity: 0.7, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>IM MODEL 크루 · {crewNickname}</span>
            <span style={{ fontSize: "1.15rem", fontWeight: 800, lineHeight: 1.3 }}>🎬 크루 홈</span>
            <span style={{ fontSize: "0.85rem", opacity: 0.85 }}>방송 일정 등록 · 결과 입력</span>
            {crewSales.map((m) => (
              <span key={m.label} style={{ fontSize: "0.9rem" }}>
                {m.label} 방송 {m.list.length}회 · 크루판매 매출 {m.crewSales.toLocaleString("ko-KR")}원 · 내 정산금 <b>{m.net.toLocaleString("ko-KR")}원</b>{(m.adjust !== 0 || m.carry !== 0) && " (환불·차감 반영)"}{m.closing && (m.closing.paid_at ? " · 지급완료" : " · 마감")}{m.pending > 0 && ` (확인 중 ${m.pending}건)`}
              </span>
            ))}
          </span>
          <span aria-hidden="true" style={{ fontSize: "1.5rem", lineHeight: 1, opacity: 0.8, flexShrink: 0 }}>›</span>
        </Link>
      )}

      {crewNickname && (
        <Link href="/crew/shipping" style={{ display: "flex", justifyContent: "space-between", margin: "0 0 1rem", padding: "0.9rem 1.25rem", borderRadius: 14, border: "1px solid #d1d5db", background: "#fff", color: "#111827", fontWeight: 700, textDecoration: "none" }}>
          <span>📦 배송 관리</span>
          <span aria-hidden="true">›</span>
        </Link>
      )}

      {/* 요약 카드 그리드 */}
      <div className="mypage-summary-grid">
        {SUMMARY.map((item) => (
          <Link key={item.href} href={item.href} className="mypage-summary-card">
            <div className="mypage-summary-icon" aria-hidden="true">
              {item.icon}
            </div>
            <div className="mypage-summary-value">
              {item.value}
              {item.suffix && (
                <span
                  style={{
                    fontSize: "0.875rem",
                    fontWeight: 600,
                    color: "var(--mb-gray-400)",
                    marginLeft: "2px",
                  }}
                >
                  {item.suffix}
                </span>
              )}
            </div>
            <div className="mypage-summary-label">{item.label}</div>
          </Link>
        ))}
      </div>

      {/* 멤버십 등급 배지 카드 — 현재 등급만 간단히 표시, 승급 조건은 팝업으로 분리 */}
      {membershipInfo && (
        <div style={{
          background: "linear-gradient(135deg, rgba(var(--mb-pink-rgb,236,72,153),0.08), rgba(168,85,247,0.06))",
          border: "1px solid rgba(var(--mb-pink-rgb,236,72,153),0.18)",
          borderRadius: 16, padding: "1.25rem 1.5rem",
          marginBottom: "1.5rem", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.625rem" }}>
            <span style={{ fontSize: "2rem" }}>{membershipInfo.currentTier.badge_emoji}</span>
            <div>
              <div style={{ fontWeight: 800, fontSize: "1.0625rem" }}>{membershipInfo.currentTier.name} 등급</div>
              <div style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", marginTop: 2 }}>
                {membershipInfo.currentTier.discount_rate > 0
                  ? `전 상품 ${membershipInfo.currentTier.discount_rate}% 할인 혜택`
                  : "등급 현황을 유지하세요"}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsGradeInfoOpen(true)}
            style={{
              flexShrink: 0,
              background: "#fff", color: "var(--mb-pink-500)",
              border: "1px solid rgba(var(--mb-pink-rgb,236,72,153),0.3)",
              borderRadius: "100px", padding: "0.5rem 0.875rem",
              fontSize: "0.8125rem", fontWeight: 700, cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            등급 안내
          </button>
        </div>
      )}

      {/* 등급 안내 팝업 — 다음 등급, 승급까지 필요 금액, 진행률 */}
      {isGradeInfoOpen && membershipInfo && (
        <div
          onClick={() => setIsGradeInfoOpen(false)}
          style={{
            position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
            background: "rgba(0, 0, 0, 0.4)", display: "flex",
            alignItems: "center", justifyContent: "center", zIndex: 1000,
            padding: "1rem"
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff", borderRadius: "20px", maxWidth: "420px",
              width: "100%", padding: "1.5rem", boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)"
            }}
          >
            <h3 style={{ fontSize: "1.125rem", fontWeight: 800, color: "var(--mb-gray-900)", margin: "0 0 1rem 0" }}>
              등급 안내
            </h3>

            <div style={{ display: "flex", alignItems: "center", gap: "0.625rem", marginBottom: "1rem" }}>
              <span style={{ fontSize: "1.75rem" }}>{membershipInfo.currentTier.badge_emoji}</span>
              <div>
                <div style={{ fontWeight: 800, fontSize: "1rem" }}>{membershipInfo.currentTier.name} 등급</div>
                <div style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", marginTop: 2 }}>
                  {membershipInfo.currentTier.discount_rate > 0
                    ? `전 상품 ${membershipInfo.currentTier.discount_rate}% 할인 혜택`
                    : "구매 실적에 따라 등급이 올라가요"}
                </div>
              </div>
            </div>

            {membershipInfo.nextTier ? (
              <div style={{ background: "var(--mb-gray-50)", borderRadius: "12px", padding: "1rem" }}>
                <div style={{ fontSize: "0.8125rem", color: "var(--mb-gray-600)" }}>
                  다음 등급: <strong style={{ color: "var(--mb-gray-900)" }}>{membershipInfo.nextTier.badge_emoji} {membershipInfo.nextTier.name}</strong>
                </div>
                <div style={{ marginTop: 4, fontSize: "0.8125rem" }}>
                  <strong style={{ color: "var(--mb-pink-500)" }}>{membershipInfo.amountToNextTier.toLocaleString()}원</strong>
                  <span style={{ color: "var(--mb-gray-600)" }}> 더 구매하면 승급</span>
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.75rem", color: "var(--mb-gray-400)", margin: "0.875rem 0 6px" }}>
                  <span>6개월 구매액: {membershipInfo.totalPurchasedLast6m.toLocaleString()}원</span>
                  <span>{membershipInfo.nextTier.name} 목표: {membershipInfo.nextTier.min_amount.toLocaleString()}원</span>
                </div>
                <div style={{ height: 8, background: "rgba(0,0,0,0.08)", borderRadius: 99, overflow: "hidden" }}>
                  <div style={{
                    height: "100%",
                    width: `${Math.min(100, (membershipInfo.totalPurchasedLast6m / membershipInfo.nextTier.min_amount) * 100)}%`,
                    background: "linear-gradient(90deg, var(--mb-pink-400), #a855f7)",
                    borderRadius: 99, transition: "width 0.5s ease",
                  }} />
                </div>
              </div>
            ) : (
              <div style={{ background: "var(--mb-gray-50)", borderRadius: "12px", padding: "1rem", fontSize: "0.8125rem", color: "var(--mb-gray-600)" }}>
                최고 등급을 유지하고 계세요! 🎉
              </div>
            )}

            <button
              type="button"
              onClick={() => setIsGradeInfoOpen(false)}
              style={{
                width: "100%", marginTop: "1.25rem", padding: "0.75rem", borderRadius: "10px",
                border: "1px solid var(--mb-gray-200)", background: "#fff", color: "var(--mb-gray-700)",
                fontWeight: 600, cursor: "pointer", fontSize: "0.875rem"
              }}
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {/* 내 주소 설정 카드 */}
      <div 
        id="address-card-section"
        style={{
          background: "#fff",
          borderRadius: "20px",
          padding: "1.5rem",
          boxShadow: "0 4px 20px rgba(0, 0, 0, 0.05)",
          border: masterUser && (!masterUser.shipping_address || !masterUser.shipping_zipcode)
            ? "2px solid var(--mb-pink-500)"
            : "1px solid var(--mb-gray-100)",
          marginBottom: "2rem"
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h2 style={{ fontSize: "1.0625rem", fontWeight: 800, color: "var(--mb-gray-900)", margin: 0 }}>
            내 주소 설정 <span style={{ color: "var(--mb-pink-500)", fontSize: "0.8rem", fontWeight: 600 }}>(필수)</span>
          </h2>
          {!isEditingAddress && (
            <button
              onClick={handleStartEditAddress}
              style={{
                background: "var(--mb-pink-500)", color: "#fff",
                border: "none", borderRadius: "8px",
                padding: "0.375rem 0.75rem", fontSize: "0.8125rem",
                fontWeight: 600, cursor: "pointer"
              }}
            >수정</button>
          )}
        </div>

        {isEditingAddress ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <input
              type="text"
              placeholder="수령인 *"
              value={addressState.recipient}
              onChange={(e) => setAddressState(prev => ({ ...prev, recipient: e.target.value }))}
              style={{
                border: "1px solid var(--mb-gray-300)",
                borderRadius: "8px", padding: "0.5rem",
                fontSize: "0.875rem", outline: "none"
              }}
            />
            <input
              type="text"
              placeholder="연락처 * (010-0000-0000)"
              value={addressState.phone}
              onChange={(e) => setAddressState(prev => ({ ...prev, phone: formatPhone(e.target.value) }))}
              inputMode="numeric"
              style={{
                border: "1px solid var(--mb-gray-300)",
                borderRadius: "8px", padding: "0.5rem",
                fontSize: "0.875rem", outline: "none"
              }}
            />
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <input
                type="text"
                placeholder="우편번호"
                value={addressState.zipcode}
                readOnly
                onClick={handleAddressSearch}
                style={{
                  flex: "1",
                  minWidth: 0,
                  border: "1px solid var(--mb-gray-300)",
                  borderRadius: "8px", padding: "0.5rem",
                  fontSize: "0.875rem", outline: "none",
                  background: "var(--mb-gray-50)", cursor: "pointer"
                }}
              />
              <button
                type="button"
                onClick={handleAddressSearch}
                style={{
                  background: "var(--mb-gray-800)", color: "#fff",
                  border: "none", borderRadius: "8px",
                  padding: "0.5rem 1rem", fontSize: "0.8125rem",
                  fontWeight: 600, cursor: "pointer"
                }}
              >우편번호 검색</button>
            </div>
            <input
              type="text"
              placeholder="기본 주소"
              value={addressState.address}
              readOnly
              onClick={handleAddressSearch}
              style={{
                border: "1px solid var(--mb-gray-300)",
                borderRadius: "8px", padding: "0.5rem",
                fontSize: "0.875rem", outline: "none",
                background: "var(--mb-gray-50)", cursor: "pointer"
              }}
            />
            <input
              type="text"
              placeholder="상세 주소"
              value={addressState.detail}
              onChange={(e) => setAddressState(prev => ({ ...prev, detail: e.target.value }))}
              style={{
                border: "1px solid var(--mb-gray-300)",
                borderRadius: "8px", padding: "0.5rem",
                fontSize: "0.875rem", outline: "none"
              }}
            />
            {addressError && <p style={{ color: "#ef4444", fontSize: "0.8125rem", margin: 0 }}>{addressError}</p>}
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
              <button
                onClick={handleAddressSave}
                disabled={isSavingAddress}
                style={{
                  background: "var(--mb-pink-500)", color: "#fff",
                  border: "none", borderRadius: "8px",
                  padding: "0.5rem 1rem", fontSize: "0.875rem",
                  fontWeight: 600, cursor: "pointer", flex: 1
                }}
              >{isSavingAddress ? "저장 중..." : "저장"}</button>
              <button
                onClick={() => {
                  setIsEditingAddress(false);
                  if (masterUser) {
                    setAddressState({
                      recipient: masterUser.shipping_recipient ?? masterUser.name ?? "",
                      phone: masterUser.shipping_phone ?? masterUser.phoneNumber ?? "",
                      zipcode: masterUser.shipping_zipcode ?? "",
                      address: masterUser.shipping_address ?? "",
                      detail: masterUser.shipping_detail ?? "",
                    });
                  }
                }}
                style={{
                  background: "#fff", color: "var(--mb-gray-600)",
                  border: "1px solid var(--mb-gray-300)", borderRadius: "8px",
                  padding: "0.5rem 1rem", fontSize: "0.875rem",
                  fontWeight: 600, cursor: "pointer"
                }}
              >취소</button>
            </div>
          </div>
        ) : (
          <div>
            {addressState.address ? (
              <div style={{ fontSize: "0.875rem", color: "var(--mb-gray-700)", lineHeight: 1.6 }}>
                <p style={{ margin: "0 0 0.25rem 0" }}><span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[수령인]</span> {addressState.recipient} ({formatPhone(addressState.phone)})</p>
                <p style={{ margin: "0 0 0.25rem 0" }}><span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[우편번호]</span> {addressState.zipcode}</p>
                <p style={{ margin: 0 }}><span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[주소]</span> {addressState.address} {addressState.detail}</p>
              </div>
            ) : (
              <div style={{ textAlign: "center", padding: "1rem 0" }}>
                <p style={{ color: "var(--mb-gray-400)", fontSize: "0.875rem", margin: "0 0 0.75rem 0" }}>등록된 주소가 없습니다. 필수 정보이오니 등록해주세요.</p>
                <button
                  onClick={handleStartEditAddress}
                  style={{
                    background: "transparent", color: "var(--mb-pink-500)",
                    border: "1px solid var(--mb-pink-500)", borderRadius: "8px",
                    padding: "0.375rem 0.75rem", fontSize: "0.8125rem",
                    fontWeight: 600, cursor: "pointer"
                  }}
                >주소 등록</button>
              </div>
            )}
          </div>
        )}
      </div>

      {isPostcodeOpen && (
        <div
          style={{
            position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)",
            zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center",
            padding: "1rem",
          }}
          onClick={() => setIsPostcodeOpen(false)}
        >
          <div
            style={{
              background: "#fff", borderRadius: "16px", width: "100%", maxWidth: "420px",
              height: "70vh", overflow: "hidden", position: "relative",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsPostcodeOpen(false)}
              style={{
                position: "absolute", top: "0.5rem", right: "0.5rem", zIndex: 1,
                background: "var(--mb-gray-100)", border: "none", borderRadius: "50%",
                width: "28px", height: "28px", fontSize: "1rem", cursor: "pointer",
              }}
            >✕</button>
            <div ref={postcodeContainerRef} style={{ width: "100%", height: "100%" }} />
          </div>
        </div>
      )}

      {/* 프로필 정보 카드 (생년월일/성별/마케팅 동의) */}
      <div style={{
        background: "#fff",
        borderRadius: "20px",
        padding: "1.5rem",
        boxShadow: "0 4px 20px rgba(0, 0, 0, 0.05)",
        border: "1px solid var(--mb-gray-100)",
        marginBottom: "2rem",
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h2 style={{ fontSize: "1.0625rem", fontWeight: 800, color: "var(--mb-gray-900)", margin: 0 }}>
            프로필 정보
          </h2>
          {!isEditingProfile && (
            <button
              onClick={() => setIsEditingProfile(true)}
              style={{
                background: "var(--mb-pink-500)", color: "#fff",
                border: "none", borderRadius: "8px",
                padding: "0.375rem 0.75rem", fontSize: "0.8125rem",
                fontWeight: 600, cursor: "pointer",
              }}
            >수정</button>
          )}
        </div>

        {isEditingProfile ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div>
              <p style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", margin: "0 0 0.5rem 0" }}>
                🎂 생년월일을 등록하시면 매년 생일에 쿠폰을 보내드려요. (선택 입력)
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1.2fr)", gap: "0.5rem" }}>
                <select
                  value={profileState.birthYear}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, birthYear: e.target.value }))}
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none", cursor: "pointer" }}
                >
                  <option value="">출생 연도</option>
                  {Array.from({ length: new Date().getFullYear() - 14 - 1899 }, (_, i) => new Date().getFullYear() - 14 - i).map((y) => (
                    <option key={y} value={String(y)}>{y}년</option>
                  ))}
                </select>
                <select
                  value={profileState.birthMonth}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, birthMonth: e.target.value }))}
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none", cursor: "pointer" }}
                >
                  <option value="">월</option>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                    <option key={m} value={String(m)}>{m}월</option>
                  ))}
                </select>
                <select
                  value={profileState.birthDay}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, birthDay: e.target.value }))}
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none", cursor: "pointer" }}
                >
                  <option value="">일</option>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={String(d)}>{d}일</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <p style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", margin: "0 0 0.5rem 0" }}>성별 (선택)</p>
              <select
                value={profileState.gender}
                onChange={(e) => setProfileState((prev) => ({ ...prev, gender: e.target.value as typeof prev.gender }))}
                style={{ border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none", cursor: "pointer", width: "100%" }}
              >
                <option value="">선택 안 함</option>
                <option value="female">여성</option>
                <option value="male">남성</option>
                <option value="other">기타</option>
              </select>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8125rem", color: "var(--mb-gray-700)", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={profileState.marketingEmail}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, marketingEmail: e.target.checked }))}
                  style={{ width: "16px", height: "16px", accentColor: "var(--mb-pink-500)", cursor: "pointer" }}
                />
                마케팅 정보 이메일 수신 동의
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.8125rem", color: "var(--mb-gray-700)", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={profileState.marketingSms}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, marketingSms: e.target.checked }))}
                  style={{ width: "16px", height: "16px", accentColor: "var(--mb-pink-500)", cursor: "pointer" }}
                />
                마케팅 정보 SMS 수신 동의
              </label>
            </div>

            <div>
              <p style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", margin: "0 0 0.5rem 0" }}>
                📢 SNS 활동 정보를 등록하시면 체험단 신청 시 자동으로 채워드려요. (선택)
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <input
                  value={profileState.snsYoutube}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, snsYoutube: e.target.value }))}
                  placeholder="유튜브 채널 URL 또는 @핸들"
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none" }}
                />
                <input
                  value={profileState.snsInstagram}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, snsInstagram: e.target.value }))}
                  placeholder="인스타그램 @아이디"
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none" }}
                />
                <input
                  value={profileState.snsBlogUrl}
                  onChange={(e) => setProfileState((prev) => ({ ...prev, snsBlogUrl: e.target.value }))}
                  placeholder="블로그 등 기타 링크 (https://...)"
                  style={{ width: "100%", border: "1px solid var(--mb-gray-300)", borderRadius: "8px", padding: "0.5rem", fontSize: "0.875rem", outline: "none" }}
                />
              </div>
            </div>

            {profileError && <p style={{ color: "#ef4444", fontSize: "0.8125rem", margin: 0 }}>{profileError}</p>}

            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
              <button
                onClick={handleSaveProfile}
                disabled={isSavingProfile}
                style={{
                  background: "var(--mb-pink-500)", color: "#fff",
                  border: "none", borderRadius: "8px",
                  padding: "0.5rem 1rem", fontSize: "0.875rem",
                  fontWeight: 600, cursor: "pointer", flex: 1,
                }}
              >{isSavingProfile ? "저장 중..." : "저장"}</button>
              <button
                onClick={() => { setIsEditingProfile(false); setProfileError(""); }}
                style={{
                  background: "#fff", color: "var(--mb-gray-600)",
                  border: "1px solid var(--mb-gray-300)", borderRadius: "8px",
                  padding: "0.5rem 1rem", fontSize: "0.875rem",
                  fontWeight: 600, cursor: "pointer",
                }}
              >취소</button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "0.875rem", color: "var(--mb-gray-700)", lineHeight: 1.8 }}>
            <p style={{ margin: 0 }}>
              <span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[생년월일]</span>{" "}
              {profileState.birthYear && profileState.birthMonth && profileState.birthDay
                ? `${profileState.birthYear}년 ${profileState.birthMonth}월 ${profileState.birthDay}일`
                : <span style={{ color: "var(--mb-pink-500)" }}>미등록 — 등록하시면 생일 쿠폰을 받으실 수 있어요 🎂</span>}
            </p>
            <p style={{ margin: 0 }}>
              <span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[성별]</span>{" "}
              {profileState.gender === "female" ? "여성" : profileState.gender === "male" ? "남성" : profileState.gender === "other" ? "기타" : "미등록"}
            </p>
            <p style={{ margin: 0 }}>
              <span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[마케팅 수신]</span>{" "}
              이메일 {profileState.marketingEmail ? "동의" : "미동의"} · SMS {profileState.marketingSms ? "동의" : "미동의"}
            </p>
            <p style={{ margin: 0 }}>
              <span style={{ fontWeight: 600, color: "var(--mb-gray-500)" }}>[SNS 활동]</span>{" "}
              {profileState.snsYoutube || profileState.snsInstagram || profileState.snsBlogUrl
                ? [profileState.snsYoutube && "유튜브", profileState.snsInstagram && "인스타그램", profileState.snsBlogUrl && "블로그"].filter(Boolean).join(" · ") + " 등록됨"
                : <span style={{ color: "var(--mb-pink-500)" }}>미등록 — 등록하시면 체험단 신청서에 자동으로 채워드려요 📢</span>}
            </p>
          </div>
        )}
      </div>

      <BiometricLoginCard />

      {/* 최근 주문 */}
      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: "1rem",
          }}
        >
          <h2
            style={{
              fontSize: "1.0625rem",
              fontWeight: 800,
              color: "var(--mb-gray-900)",
              margin: 0,
            }}
          >
            최근 주문
          </h2>
          <Link
            href="/mypage/orders"
            style={{
              fontSize: "0.875rem",
              color: "var(--mb-pink-500)",
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            전체 보기 →
          </Link>
        </div>

        {isLoadingOrders ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {[1, 2].map((i) => (
              <div
                key={i}
                className="skeleton"
                style={{ height: "160px", borderRadius: "20px" }}
              />
            ))}
          </div>
        ) : recentOrders.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            {recentOrders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                onCancelled={(orderId) =>
                  setRecentOrders((prev) =>
                    prev.map((o) => (o.id === orderId ? { ...o, status: "cancelled" } : o))
                  )
                }
              />
            ))}
          </div>
        ) : (
          <div className="order-empty">
            <div className="order-empty-icon" aria-hidden="true">📦</div>
            <h3>아직 주문 내역이 없습니다</h3>
            <p>마음에 드는 상품을 구매해보세요!</p>
            <Link href="/products" className="hero-cta-primary">
              쇼핑하러 가기
            </Link>
          </div>
        )}
      </div>

      {/* 로그아웃 / 회원 탈퇴(계정 삭제) 버튼 */}
      <div style={{
        marginTop: "4rem", borderTop: "1px solid var(--mb-gray-100)", paddingTop: "1.5rem",
        display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem",
      }}>
        <button
          onClick={handleLogout}
          disabled={isLoggingOut}
          style={{
            background: "transparent",
            border: "1px solid var(--mb-gray-300)",
            color: "var(--mb-gray-600)",
            padding: "0.5rem 0.875rem",
            borderRadius: "10px",
            fontSize: "0.8125rem",
            fontWeight: 600,
            cursor: "pointer",
            transition: "all 0.2s"
          }}
        >
          {isLoggingOut ? "로그아웃 중..." : "로그아웃"}
        </button>
        <button
          type="button"
          onClick={() => {
            setWithdrawAgree(false);
            setIsWithdrawOpen(true);
          }}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--mb-gray-400)",
            fontSize: "0.8125rem",
            textDecoration: "underline",
            cursor: "pointer",
            padding: "0.25rem"
          }}
        >
          회원 탈퇴 (계정 삭제)
        </button>
      </div>

      {/* 회원 탈퇴 안내 및 최종 동의 모달 */}
      {isWithdrawOpen && (
        <div style={{
          position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
          background: "rgba(0, 0, 0, 0.4)", display: "flex",
          alignItems: "center", justifyContent: "center", zIndex: 1000,
          padding: "1rem"
        }}>
          <div style={{
            background: "#fff", borderRadius: "20px", maxWidth: "480px",
            width: "100%", padding: "1.5rem", boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)"
          }}>
            <h3 style={{ fontSize: "1.125rem", fontWeight: 800, color: "var(--mb-gray-900)", margin: "0 0 1rem 0" }}>
              회원 탈퇴 안내 (계정 삭제)
            </h3>
            
            <div style={{
              background: "var(--mb-gray-50)", padding: "1rem", borderRadius: "12px",
              fontSize: "0.8125rem", lineHeight: "1.6", color: "var(--mb-gray-600)",
              marginBottom: "1.25rem", maxHeight: "240px", overflowY: "auto"
            }}>
              <p style={{ margin: "0 0 0.75rem 0", fontWeight: 700, color: "#ef4444" }}>
                ※ 탈퇴 전 반드시 아래 유의사항을 확인해 주시기 바랍니다.
              </p>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <li>탈퇴 시 고객님의 회원 정보와 위시리스트, 적립된 포인트 정보는 **즉시 영구 삭제되며 복구가 불가능**합니다.</li>
                <li>단, 전자상거래 등에서의 소비자보호에 관한 법률 등 관련 법령의 규정에 의하여 **구매/결제 및 배송 관련 기록은 5년간 보관**된 후 자동으로 파기됩니다.</li>
                <li>이미 결제가 완료되어 배송 대기 중이거나 배송 중인 상품이 있는 경우, 배송 완료 후 탈퇴 처리가 완료됩니다.</li>
                <li>회원 탈퇴와 동시에 연동된 아임모델 공화국 통합 계정 정보의 아임모델 라이브 연동 내역이 해제되며, 기기 내의 로컬 로그인 토큰은 파기됩니다.</li>
              </ul>
            </div>

            <div style={{ display: "flex", alignItems: "flex-start", gap: "0.5rem", marginBottom: "1.5rem" }}>
              <input
                type="checkbox"
                id="agree-withdraw"
                checked={withdrawAgree}
                onChange={(e) => setWithdrawAgree(e.target.checked)}
                style={{ cursor: "pointer", marginTop: "0.2rem" }}
              />
              <label htmlFor="agree-withdraw" style={{ fontSize: "0.8125rem", color: "var(--mb-gray-800)", cursor: "pointer", fontWeight: 600, lineHeight: "1.4" }}>
                안내 사항을 모두 확인하였으며, 이에 동의하고 계정을 영구 삭제하겠습니다.
              </label>
            </div>

            <div style={{ display: "flex", gap: "0.75rem" }}>
              <button
                type="button"
                onClick={() => setIsWithdrawOpen(false)}
                disabled={isWithdrawing}
                style={{
                  flex: 1, padding: "0.75rem", borderRadius: "10px", border: "1px solid var(--mb-gray-200)",
                  background: "#fff", color: "var(--mb-gray-700)", fontWeight: 600, cursor: "pointer", fontSize: "0.875rem"
                }}
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleWithdraw}
                disabled={isWithdrawing || !withdrawAgree}
                style={{
                  flex: 1, padding: "0.75rem", borderRadius: "10px", border: "none",
                  background: withdrawAgree ? "#ef4444" : "var(--mb-gray-300)",
                  color: "#fff", fontWeight: 700, cursor: withdrawAgree ? "pointer" : "not-allowed", fontSize: "0.875rem",
                  transition: "background 0.2s"
                }}
              >
                {isWithdrawing ? "탈퇴 처리 중..." : "회원 탈퇴"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
