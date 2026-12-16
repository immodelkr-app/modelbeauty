// ============================================================
// GET  /api/admin/staff — 부계정 목록
// POST /api/admin/staff — 부계정 생성 { loginId, password }
// 부계정 = app_metadata.role 'staff' (권한 범위는 auth-admin.ts requireStaff 참고)
// ============================================================

import type { User } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { staffEmail, staffId } from "@/lib/staff";

export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const admin = createSupabaseAdmin();
    const staff: User[] = [];
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      staff.push(...data.users.filter((u) => u.app_metadata?.role === "staff"));
      if (data.users.length < 1000) break;
    }
    return Response.json({
      success: true,
      data: staff.map((u) => ({
        id: u.id,
        loginId: staffId(u.email ?? ""),
        createdAt: u.created_at,
        lastSignInAt: u.last_sign_in_at ?? null,
      })),
    });
  } catch (err) {
    console.error("[GET /api/admin/staff]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { loginId, password } = await request.json();
    if (typeof loginId !== "string" || !/^[a-z0-9_]{4,20}$/.test(loginId)) {
      return Response.json({ success: false, error: "아이디는 영문 소문자·숫자·_ 4~20자로 입력해주세요." }, { status: 400 });
    }
    if (typeof password !== "string" || password.length < 8) {
      return Response.json({ success: false, error: "비밀번호는 8자 이상이어야 합니다." }, { status: 400 });
    }

    const { error } = await createSupabaseAdmin().auth.admin.createUser({
      email: staffEmail(loginId),
      password,
      email_confirm: true,
      app_metadata: { role: "staff" },
    });
    if (error?.code === "email_exists") {
      return Response.json({ success: false, error: "이미 사용 중인 아이디입니다." }, { status: 409 });
    }
    if (error) throw error;
    return Response.json({ success: true }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/staff]", err);
    return Response.json({ success: false, error: "부계정을 만들지 못했습니다." }, { status: 500 });
  }
}
