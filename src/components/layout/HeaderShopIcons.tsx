"use client";

// ============================================================
// HeaderShopIcons — 장바구니 아이콘 (로그인 시에만 노출)
// 비로그인 상태에서는 로그인/회원가입 버튼만 보이도록 정리
// ============================================================

import { useAuthStore } from "@/store/auth.store";
import HeaderCartButton from "@/components/layout/HeaderCartButton";

export default function HeaderShopIcons() {
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);

  if (!isLoggedIn) {
    return null;
  }

  return <HeaderCartButton />;
}
