// ============================================================
// PATCH  /api/admin/staff/[id] — 부계정 비밀번호 변경 { password }
// DELETE /api/admin/staff/[id] — 부계정 삭제 (즉시 접근 차단)
// ============================================================

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

// 일반 회원·관리자 계정이 이 API로 변경/삭제되지 않도록 부계정인지 확인
async function isStaffAccount(id: string) {
  const { data } = await createSupabaseAdmin().auth.admin.getUserById(id);
  return data.user?.app_metadata?.role === "staff";
}

const notFound = () =>
  Response.json({ success: false, error: "부계정을 찾을 수 없습니다." }, { status: 404 });

export async function PATCH(request: Request, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { password } = await request.json();
    if (typeof password !== "string" || password.length < 8) {
      return Response.json({ success: false, error: "비밀번호는 8자 이상이어야 합니다." }, { status: 400 });
    }
    if (!(await isStaffAccount(id))) return notFound();

    const { error } = await createSupabaseAdmin().auth.admin.updateUserById(id, { password });
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/admin/staff/[id]]", err);
    return Response.json({ success: false, error: "비밀번호를 변경하지 못했습니다." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    if (!(await isStaffAccount(id))) return notFound();

    const { error } = await createSupabaseAdmin().auth.admin.deleteUser(id);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[DELETE /api/admin/staff/[id]]", err);
    return Response.json({ success: false, error: "부계정을 삭제하지 못했습니다." }, { status: 500 });
  }
}
