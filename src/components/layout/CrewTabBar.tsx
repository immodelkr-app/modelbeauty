"use client";

// 앱 하단 크루 메뉴 — 크루로 연결된 계정에만 보인다

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthStore } from "@/store/auth.store";
import { NOTICE_READ_EVENT, type MyNotice } from "@/lib/crew-notice";

const TABS = [
  { href: "/crew", icon: "🎬", label: "크루 홈" },
  { href: "/crew/orders", icon: "📝", label: "주문내역" },
  { href: "/crew/shipping", icon: "📦", label: "배송" },
  { href: "/mypage", icon: "👤", label: "마이페이지" },
  { href: "/", icon: "🛍️", label: "쇼핑몰" },
];
// 하단에 입력창·결제 버튼이 있는 화면과 관리자·업체 화면에서는 숨긴다
const HIDDEN = /^\/(admin|partner|login|signup|live|live-order|checkout|pay)(\/|$)/;

export default function CrewTabBar() {
  const path = usePathname();
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const [isCrew, setIsCrew] = useState(false);
  const [hasNotice, setHasNotice] = useState(false);
  const hidden = HIDDEN.test(path);

  useEffect(() => {
    if (!isLoggedIn || hidden || isCrew) return;
    fetch("/api/crew/me")
      .then((r) => r.json())
      .then((r) => setIsCrew(!!r.data))
      .catch(() => {});
  }, [isLoggedIn, hidden, isCrew]);

  // 새 공지 빨간 점: 화면을 옮길 때와 공지를 확인했을 때 다시 센다
  useEffect(() => {
    if (!isLoggedIn || !isCrew || hidden) return;
    const check = () =>
      fetch("/api/crew/notices")
        .then((r) => r.json())
        .then((r) => r.success && setHasNotice(r.data.some((n: MyNotice) => n.isNew)))
        .catch(() => {});
    check();
    window.addEventListener(NOTICE_READ_EVENT, check);
    return () => window.removeEventListener(NOTICE_READ_EVENT, check);
  }, [isLoggedIn, isCrew, hidden, path]);

  if (!isLoggedIn || !isCrew || hidden) return null;
  // 전용 탭이 없는 하위 화면(반품·개인결제 등)은 크루 홈·마이페이지 탭을 켠다
  const current = TABS.find((t) => t.href === path) ?? TABS.find((t) => t.href !== "/" && path.startsWith(`${t.href}/`));
  return (
    <>
      <div aria-hidden="true" style={{ flexShrink: 0, height: "calc(64px + env(safe-area-inset-bottom, 0px))" }} />
      <nav aria-label="크루 메뉴" style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 40, display: "flex", background: "#fff", borderTop: "1px solid #e5e7eb", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
        {TABS.map((t) => {
          const active = t === current;
          return (
            <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
              style={{ flex: 1, minHeight: 60, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, fontSize: "0.72rem", fontWeight: active ? 700 : 500, color: active ? "var(--mb-pink-600)" : "#4b5563", textDecoration: "none" }}>
              <span aria-hidden="true" style={{ position: "relative", fontSize: "1.2rem", lineHeight: 1 }}>
                {t.icon}
                {t.href === "/crew" && hasNotice && <span style={{ position: "absolute", top: -3, right: -7, width: 9, height: 9, borderRadius: "50%", background: "#dc2626" }} />}
              </span>
              {t.label}
              {t.href === "/crew" && hasNotice && <span className="sr-only">새 공지 있음</span>}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
