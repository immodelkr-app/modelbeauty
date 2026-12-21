// ============================================================
// POST   /api/admin/vendors/[id]/account — 업체 로그인 계정 발급 { loginId, password }
// PATCH  /api/admin/vendors/[id]/account — 비밀번호 재설정 { password }
// DELETE /api/admin/vendors/[id]/account — 계정 삭제 (업체 정보·상품·정산은 그대로)
// 업체는 관리자 로그인 화면(/login?mode=admin)에 아이디로 로그인 → /partner
// ============================================================

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { staffEmail } from "@/lib/staff";

type Ctx = { params: Promise<{ id: string }> };
const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });
const badPassword = (p: unknown) => typeof p !== "string" || p.length < 8;

async function linkedUserId(admin: ReturnType<typeof createSupabaseAdmin>, vendorId: string) {
  const { data, error } = await admin.from("vendors").select("auth_user_id").eq("id", vendorId).maybeSingle();
  if (error) throw error;
  return data; // null = 업체 없음
}

export async function POST(request: Request, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { loginId, password } = await request.json();
    if (typeof loginId !== "string" || !/^[a-z0-9_]{4,20}$/.test(loginId)) return fail("아이디는 영문 소문자·숫자·_ 4~20자로 입력해주세요.", 400);
    if (badPassword(password)) return fail("비밀번호는 8자 이상이어야 합니다.", 400);

    const admin = createSupabaseAdmin();
    const vendor = await linkedUserId(admin, id);
    if (!vendor) return fail("업체를 찾을 수 없습니다.", 404);
    if (vendor.auth_user_id) return fail("이미 계정이 있습니다. 비밀번호 재설정을 이용하세요.", 409);

    const { data, error } = await admin.auth.admin.createUser({
      email: staffEmail(loginId),
      password,
      email_confirm: true,
      app_metadata: { role: "vendor" },
    });
    if (error?.code === "email_exists") return fail("이미 사용 중인 아이디입니다.", 409);
    if (error) throw error;

    const { error: linkErr } = await admin.from("vendors").update({ auth_user_id: data.user.id }).eq("id", id);
    if (linkErr) {
      await admin.auth.admin.deleteUser(data.user.id); // 연결 실패 시 주인 없는 계정을 남기지 않는다
      throw linkErr;
    }
    return Response.json({ success: true }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/vendors/[id]/account]", err);
    return fail("계정을 만들지 못했습니다.", 500);
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { password } = await request.json();
    if (badPassword(password)) return fail("비밀번호는 8자 이상이어야 합니다.", 400);

    const admin = createSupabaseAdmin();
    const vendor = await linkedUserId(admin, id);
    if (!vendor?.auth_user_id) return fail("발급된 계정이 없습니다.", 404);
    const { error } = await admin.auth.admin.updateUserById(vendor.auth_user_id, { password });
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/admin/vendors/[id]/account]", err);
    return fail("비밀번호를 바꾸지 못했습니다.", 500);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    const vendor = await linkedUserId(admin, id);
    if (!vendor?.auth_user_id) return fail("발급된 계정이 없습니다.", 404);
    // auth 사용자 삭제 시 vendors.auth_user_id는 ON DELETE SET NULL로 비워진다
    const { error } = await admin.auth.admin.deleteUser(vendor.auth_user_id);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[DELETE /api/admin/vendors/[id]/account]", err);
    return fail("계정을 삭제하지 못했습니다.", 500);
  }
}
