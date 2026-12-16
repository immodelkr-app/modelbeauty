// ============================================================
// auth-admin.ts — 관리자 권한 검증 헬퍼
// Supabase Auth app_metadata의 role로 판별
// ============================================================
// 반드시 app_metadata를 사용해야 합니다 — user_metadata는 로그인한
// 본인이 클라이언트에서 직접 수정할 수 있고(supabase.auth.updateUser),
// 소셜 로그인 시에는 매 로그인마다 OAuth 프로바이더 프로필로 통째로
// 덮어써집니다. app_metadata는 서비스 롤(관리자 API)에서만 쓸 수 있어
// 유저 본인도, OAuth 로그인도 건드릴 수 없습니다.

import { createHash, timingSafeEqual } from "crypto";
import { headers } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const sha256 = (v: string) => createHash("sha256").update(v).digest();

/** 비서 AI(피클): Authorization: Bearer {PICKLE_API_KEY} — 키가 없거나 32자 미만이면 비활성 */
async function isPickle(): Promise<boolean> {
  const key = process.env.PICKLE_API_KEY?.trim();
  if (!key || key.length < 32) return false;
  const auth = (await headers()).get("authorization") ?? "";
  return timingSafeEqual(sha256(auth), sha256(`Bearer ${key}`));
}

async function getRole(): Promise<string | null> {
  try {
    if (await isPickle()) return "pickle";

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    return user?.app_metadata?.role ?? null;
  } catch {
    return null;
  }
}

// super_admin: admin@immodel.kr 계정에 설정된 상위 역할 — 관리자 권한 포함
// pickle: 비서 AI — 관리자와 동일 권한 (API 키로만 인증, 로그인 계정 없음)
const ADMIN_ROLES = ["admin", "super_admin", "pickle"];

/**
 * 현재 요청의 세션에서 관리자 여부를 확인합니다. (부계정은 false)
 * app_metadata에 { role: 'admin' }이 있어야 합니다.
 */
export async function isAdmin(): Promise<boolean> {
  return ADMIN_ROLES.includes((await getRole()) ?? "");
}

/** 관리자 또는 부계정(role: 'staff') 여부 */
export async function isStaffOrAdmin(): Promise<boolean> {
  return ["staff", ...ADMIN_ROLES].includes((await getRole()) ?? "");
}

/**
 * 관리자가 아닌 경우 403 Response를 반환하는 헬퍼.
 * Route Handler에서 사용:
 *
 * ```ts
 * const notAllowed = await requireAdmin();
 * if (notAllowed) return notAllowed;
 * ```
 */
export async function requireAdmin(): Promise<Response | null> {
  const admin = await isAdmin();
  if (!admin) {
    return Response.json(
      { success: false, error: "관리자 권한이 필요합니다." },
      { status: 403 }
    );
  }
  return null;
}

/**
 * 부계정에도 열어줄 API에만 사용 (대시보드·상품·주문·개인결제·라이브).
 * 삭제·전체 발송·설정 등 나머지는 requireAdmin()을 그대로 쓴다.
 */
export async function requireStaff(): Promise<Response | null> {
  if (await isStaffOrAdmin()) return null;
  return Response.json(
    { success: false, error: "관리자 권한이 필요합니다." },
    { status: 403 }
  );
}
