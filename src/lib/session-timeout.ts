// ============================================================
// 세션 유효시간 관리
// 1) 일반 회원·크루: 로그인 후 30일간 유지
// 2) 관리자·직원·입점업체: 로그인 후 3시간, 또는 화면 조작(클릭/터치/키입력/스크롤)
//    없이 1시간 30분이 지나면 자동 로그아웃
//
// 로그인 시각 기록은 실제 Supabase 인증 세션과 동일하게 "쿠키"에 저장한다.
// (localStorage에 저장했을 때, 브라우저의 사이트 데이터 정리 정책 등으로
//  로그인 세션 쿠키는 살아있는데 이 기록만 사라지면 "방금 로그인한 것"으로
//  오인해 만료 타이머가 조용히 리셋되어 로그아웃이 걸리지 않는 문제가 있었음)
// ============================================================

const LOGIN_AT_KEY = "mb_login_at";
const LAST_ACTIVITY_KEY = "mb_last_activity_at";
const COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60; // 브라우저 쿠키 만료 상한(400일) — 실질적으로 세션 쿠키와 동행

function setCookie(key: string, value: string) {
  try {
    const secure = typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${key}=${value}; Path=/; Max-Age=${COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
  } catch {
    // 접근 불가 환경(프라이빗 모드 등) 무시
  }
}

function getCookie(key: string): string | null {
  try {
    const match = document.cookie.match(new RegExp(`(?:^|; )${key}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function removeCookie(key: string) {
  try {
    document.cookie = `${key}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    // 무시
  }
}

const MEMBER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30일
const PRIVILEGED_MAX_AGE_MS = 3 * 60 * 60 * 1000; // 3시간
const PRIVILEGED_IDLE_MS = 90 * 60 * 1000; // 1시간 30분
const PRIVILEGED_ROLES = ["staff", "admin", "super_admin", "vendor"];

/** 다시 로그인할 화면: 관리자 화면에 있었으면 관리자 로그인(로그인 후 보던 화면으로 복귀) */
export function loginPathFor(pathname: string): string {
  return /^\/admin(\/|$)/.test(pathname) ? `/login?mode=admin&redirect=${encodeURIComponent(pathname)}` : "/login";
}

export function markLoginAt(timestamp: number = Date.now()) {
  setCookie(LOGIN_AT_KEY, String(timestamp));
}

export function getLoginAt(): number | null {
  const raw = getCookie(LOGIN_AT_KEY);
  return raw ? Number(raw) : null;
}

export function clearLoginAt() {
  removeCookie(LOGIN_AT_KEY);
  removeCookie(LAST_ACTIVITY_KEY);
}

/** role: Supabase app_metadata.role (일반 회원·크루는 없음) */
export function isSessionExpired(role?: string): boolean {
  const loginAt = getLoginAt();
  if (!loginAt) return false;
  const age = Date.now() - loginAt;
  if (!role || !PRIVILEGED_ROLES.includes(role)) return age > MEMBER_MAX_AGE_MS;
  return age > PRIVILEGED_MAX_AGE_MS || isIdleExpired();
}

export function markActivity(timestamp: number = Date.now()) {
  setCookie(LAST_ACTIVITY_KEY, String(timestamp));
}

export function getLastActivityAt(): number | null {
  const raw = getCookie(LAST_ACTIVITY_KEY);
  return raw ? Number(raw) : null;
}

export function isIdleExpired(): boolean {
  // 이전 로그인 때의 활동 기록이 남아 있을 수 있어 로그인 시각과 비교해 더 최근 것을 쓴다
  const lastActivity = Math.max(getLastActivityAt() ?? 0, getLoginAt() ?? 0);
  if (!lastActivity) return false;
  return Date.now() - lastActivity > PRIVILEGED_IDLE_MS;
}
