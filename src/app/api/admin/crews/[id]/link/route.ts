import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type Ctx = { params: Promise<{ id: string }> };

/** POST /api/admin/crews/[id]/link - 크루에 등록된 휴대폰 번호로 아임모델 라이브 로그인 계정을 찾아 연결 */
export async function POST(_request: NextRequest, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    const { data: crew, error } = await admin.from("live_crews").select("phone").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!crew) return NextResponse.json({ success: false, error: "크루를 찾을 수 없습니다." }, { status: 404 });

    const phone = String(crew.phone ?? "").replace(/\D/g, "");
    if (phone.length < 10) return NextResponse.json({ success: false, error: "크루 연락처가 올바르지 않습니다." }, { status: 400 });

    const { data: users, error: fErr } = await admin.rpc("find_local_auth_user", { p_phone: phone, p_nickname: null });
    if (fErr) throw fErr;
    const user = users?.[0];
    if (!user) return NextResponse.json({ success: false, error: "이 연락처로 가입된 아임모델 라이브 계정이 없습니다. 크루가 먼저 회원가입해야 합니다." }, { status: 404 });

    const { error: uErr } = await admin.from("live_crews").update({ auth_user_id: user.id }).eq("id", id);
    if (uErr) {
      if (uErr.code === "23505") return NextResponse.json({ success: false, error: "이 계정은 이미 다른 크루에 연결되어 있습니다." }, { status: 409 });
      throw uErr;
    }
    const meta = user.user_metadata ?? {};
    return NextResponse.json({ success: true, data: { account: meta.name || meta.nickname || user.email } });
  } catch (error) {
    console.error("[POST /api/admin/crews/[id]/link]", error);
    return NextResponse.json({ success: false, error: "계정 연결에 실패했습니다." }, { status: 500 });
  }
}

/** DELETE /api/admin/crews/[id]/link - 계정 연결 해제 */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { error } = await createSupabaseAdmin().from("live_crews").update({ auth_user_id: null }).eq("id", id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/admin/crews/[id]/link]", error);
    return NextResponse.json({ success: false, error: "연결 해제에 실패했습니다." }, { status: 500 });
  }
}
