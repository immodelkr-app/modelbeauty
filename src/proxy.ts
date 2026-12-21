// ============================================================
// proxy.ts — 세션 갱신 및 보호 경로 인증 처리
// Next.js 16: middleware.ts가 proxy.ts로 변경됨
// ============================================================

import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// 로그인이 필요한 보호 경로
const PROTECTED_PATHS = ["/account", "/orders", "/checkout", "/mypage", "/points", "/coupons", "/crew", "/partner"];

// 로그인 상태에서 접근 불가한 경로 (로그인 페이지)
const AUTH_PATHS = ["/login"];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Supabase 세션 쿠키 갱신을 위한 응답 객체 생성
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      db: { schema: "model_beauty" },
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // 세션 갱신 (중요: getUser()로 세션 유효성 검증)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isProtectedPath = PROTECTED_PATHS.some((p) => pathname.startsWith(p));
  const isAuthPath = AUTH_PATHS.some((p) => pathname.startsWith(p));

  // 보호 경로 → 비로그인 시 /login으로 리다이렉트
  if (isProtectedPath && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 로그인 페이지 → 이미 로그인된 경우 메인 페이지로 리다이렉트
  // 관리자 로그인(mode=admin)은 일반 회원으로 로그인돼 있어도 열어주고, 이미 관리자면 관리자 화면으로 보낸다
  if (isAuthPath && user && request.nextUrl.searchParams.get("mode") === "admin") {
    if (user.app_metadata?.role === "vendor") return NextResponse.redirect(new URL("/partner", request.url));
    if (!["staff", "admin", "super_admin"].includes(user.app_metadata?.role)) return response;
    const target = request.nextUrl.searchParams.get("redirect") ?? "";
    return NextResponse.redirect(new URL(/^\/admin(\/|$)/.test(target) ? target : "/admin", request.url));
  }
  if (isAuthPath && user) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * 아래 경로를 제외한 모든 요청에 proxy 적용:
     * - api (API 라우트)
     * - _next/static (정적 파일)
     * - _next/image (이미지 최적화)
     * - favicon.ico, sitemap.xml, robots.txt
     */
    "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
