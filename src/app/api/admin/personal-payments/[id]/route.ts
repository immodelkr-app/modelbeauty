// ============================================================
// PATCH /api/admin/personal-payments/[id] — 결제 전 링크 취소 (관리자 전용)
// 이미 결제된 건의 환불은 토스 상점관리자에서 처리 (여기선 결제대기만 취소 가능)
// ============================================================

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function PATCH(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .update({ status: "canceled" })
      .eq("id", id)
      .eq("status", "pending")
      .select("id");
    if (error) throw error;
    if (!data?.length) {
      return Response.json({ success: false, error: "결제대기 상태인 링크만 취소할 수 있습니다." }, { status: 400 });
    }
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PATCH /api/admin/personal-payments/[id]]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
