"use client";

// ============================================================
// 관리자 레이아웃 — 다크 사이드바 + 메인 영역
// 비관리자 접근 시 관리자 로그인으로 이동
// ============================================================

import "@/app/admin/admin.css";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loginPathFor } from "@/lib/session-timeout";

const NAV = [
  { section: "메뉴", staff: true },
  { href: "/admin", label: "대시보드", icon: "📊", exact: true, staff: true },
  { href: "/admin/products", label: "상품 관리", icon: "🛍️", staff: true },
  { href: "/admin/categories", label: "카테고리", icon: "🗂️" },
  { href: "/admin/orders", label: "주문 관리", icon: "📦", staff: true },
  { href: "/admin/personal-payments", label: "개인결제", icon: "💳", staff: true },
  { href: "/admin/live-orders", label: "라이브 주문서", icon: "📝", staff: true },
  { href: "/admin/live", label: "라이브 관리", icon: "🎥", staff: true },
  { href: "/admin/users", label: "회원 관리", icon: "👥" },
  { href: "/admin/membership", label: "멤버십 등급", icon: "🏆" },
  { href: "/admin/crews", label: "크루 관리", icon: "🎙️" },
  { href: "/admin/crew-notices", label: "크루 공지", icon: "📢" },
  { href: "/admin/external-activities", label: "크루 방송 관리", icon: "📅" },
  { href: "/admin/vendors", label: "업체 관리", icon: "🏢" },
  { href: "/admin/trials", label: "체험단·오디션 관리", icon: "🎁" },
  { href: "/admin/reviews", label: "구매 후기 관리", icon: "📝" },
  { href: "/admin/trial-reviews", label: "체험 후기 관리", icon: "📔" },
  { href: "/admin/inquiries", label: "1:1 문의 관리", icon: "💬" },
  { href: "/admin/coupons", label: "쿠폰 관리", icon: "🎟️" },
  { href: "/admin/push", label: "푸시 관리", icon: "🔔" },
  { section: "정산" },
  { href: "/admin/crew-sales", label: "크루 방송 매출", icon: "📈" },
  { href: "/admin/settlements", label: "크루 정산", icon: "💰" },
  { href: "/admin/vendor-settlements", label: "업체 정산", icon: "📊" },
  { section: "시스템" },
  { href: "/admin/staff", label: "부계정 관리", icon: "🔑" },
  { href: "/admin/settings", label: "설정", icon: "⚙️" },
] as const;

// staff: true 항목만 부계정에 노출 (실제 차단은 API의 requireAdmin/requireStaff)
const STAFF_NAV = NAV.filter((i) => "staff" in i);
const isStaffPath = (pathname: string) =>
  STAFF_NAV.some((i) => "href" in i && (pathname === i.href || (i.href !== "/admin" && pathname.startsWith(`${i.href}/`))));

function AdminSidebar({ pathname, open, isStaff }: { pathname: string; open: boolean; isStaff: boolean }) {
  return (
    <aside className={`admin-sidebar${open ? " open" : ""}`}>
      <div className="admin-sidebar-brand">
        <div className="admin-sidebar-brand-title">
          <span>💄</span> IM MODEL LIVE
        </div>
        <div className="admin-sidebar-brand-sub">Admin Console</div>
      </div>

      <nav className="admin-nav" aria-label="관리자 메뉴">
        {(isStaff ? STAFF_NAV : NAV).map((item) => {
          if ("section" in item) {
            return (
              <div key={item.section} className="admin-nav-section">
                {item.section}
              </div>
            );
          }
          const isActive =
            "exact" in item && item.exact
              ? pathname === item.href
              : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`admin-nav-link${isActive ? " active" : ""}`}
              aria-current={isActive ? "page" : undefined}
            >
              <span className="admin-nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="admin-sidebar-footer">
        <Link href="/" className="admin-nav-link" aria-label="쇼핑몰 바로가기">
          <span className="admin-nav-icon" aria-hidden="true">🏪</span>
          쇼핑몰 보기
        </Link>
      </div>
    </aside>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [isStaff, setIsStaff] = useState(false);
  const [pageTitle, setPageTitle] = useState("대시보드");
  const [menuOpen, setMenuOpen] = useState(false);

  // 메뉴 이동 시 모바일 드로어 닫기
  useEffect(() => setMenuOpen(false), [pathname]);

  useEffect(() => {
    // 관리자 권한 확인 (stats API 호출로 간접 확인)
    fetch("/api/admin/stats")
      .then(async (r) => {
        if (r.status === 403) {
          router.replace(loginPathFor(window.location.pathname));
          return;
        }
        setIsStaff((await r.json()).isStaff === true);
        setAuthorized(true);
      })
      .catch(() => {
        setAuthorized(true); // 네트워크 오류는 일단 통과
      });
  }, [router]);

  const blocked = isStaff && !isStaffPath(pathname);
  useEffect(() => {
    if (blocked) router.replace("/admin");
  }, [blocked, router]);

  useEffect(() => {
    const titles: Record<string, string> = {
      "/admin": "대시보드",
      "/admin/products": "상품 관리",
      "/admin/categories": "카테고리",
      "/admin/orders": "주문 관리",
      "/admin/personal-payments": "개인결제",
      "/admin/live-orders": "라이브 주문서",
      "/admin/live": "라이브 관리",
      "/admin/users": "회원 관리",
      "/admin/crews": "크루 관리",
      "/admin/crew-notices": "크루 공지",
      "/admin/external-activities": "크루 방송 관리",
      "/admin/vendors": "업체 관리",
      "/admin/trials": "체험단·오디션 관리",
      "/admin/reviews": "구매 후기 관리",
      "/admin/trial-reviews": "체험 후기 관리",
      "/admin/inquiries": "1:1 문의 관리",
      "/admin/coupons": "쿠폰 관리",
      "/admin/push": "푸시 관리",
      "/admin/crew-sales": "크루 방송 매출",
      "/admin/settlements": "크루 정산",
      "/admin/vendor-settlements": "업체 정산",
      "/admin/staff": "부계정 관리",
      "/admin/settings": "설정",
    };
    setPageTitle(
      Object.entries(titles).find(([k]) =>
        k === "/admin" ? pathname === "/admin" : pathname.startsWith(k)
      )?.[1] ?? "관리자"
    );
  }, [pathname]);

  // 권한 확인 중
  if (authorized === null) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f8f9fc",
        }}
      >
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2rem", marginBottom: "1rem" }}>⏳</div>
          <p style={{ color: "#6b7280", fontSize: "0.9rem" }}>
            권한 확인 중...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`admin-shell${isStaff ? " is-staff" : ""}`}>
      <AdminSidebar pathname={pathname} open={menuOpen} isStaff={isStaff} />
      {menuOpen && (
        <div className="admin-sidebar-backdrop" onClick={() => setMenuOpen(false)} />
      )}

      <div className="admin-main">
        {/* 모바일 탑바 */}
        <div className="admin-mobile-topbar">
          <span className="admin-mobile-brand">
            <button
              type="button"
              className="admin-mobile-menu-btn"
              aria-label="관리자 메뉴 열기"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(true)}
            >
              ☰
            </button>
            💄 MB Admin
          </span>
          <Link
            href="/"
            style={{ fontSize: "0.8125rem", color: "rgba(255,255,255,0.5)" }}
          >
            쇼핑몰 →
          </Link>
        </div>

        {/* 데스크탑 탑바 */}
        <header className="admin-topbar">
          <h1 className="admin-topbar-title">{pageTitle}</h1>
          <div className="admin-topbar-actions" style={{ display: "flex", gap: "0.5rem" }}>
            <Link href="/" className="admin-btn admin-btn-secondary admin-btn-sm">
              🏪 쇼핑몰
            </Link>
            <button
              onClick={async () => {
                if (confirm("관리자 로그아웃 하시겠습니까?")) {
                  try {
                    const res = await fetch("/api/auth/logout", { method: "POST" });
                    if (res.ok) {
                      window.location.href = "/";
                    }
                  } catch {
                    alert("로그아웃 중 오류가 발생했습니다.");
                  }
                }
              }}
              className="admin-btn admin-btn-secondary admin-btn-sm"
              style={{
                borderColor: "rgba(239, 68, 68, 0.4)",
                color: "#ef4444"
              }}
            >
              🚪 로그아웃
            </button>
          </div>
        </header>

        <div className="admin-content">{!blocked && children}</div>
      </div>
    </div>
  );
}
