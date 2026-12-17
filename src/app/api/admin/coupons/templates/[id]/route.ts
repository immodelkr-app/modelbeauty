// ============================================================
// DELETE /api/admin/coupons/templates/[id] — 쿠폰 삭제
// 발급 이력이 없으면 완전 삭제, 있으면 발급만 중지(회원이 가진 쿠폰은 유효기간까지 사용 가능)
// ============================================================

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();

    // 진행 중인 라이브 이벤트 경품이면 당첨자 지급이 실패하므로 막는다
    for (const table of ["live_game_rounds", "live_keyword_events"]) {
      const { data, error } = await admin.from(table).select("id").eq("coupon_template_id", id).eq("status", "active").limit(1);
      if (error) throw error;
      if (data.length) {
        return Response.json({ success: false, error: "진행 중인 라이브 이벤트의 경품입니다. 이벤트를 끝낸 뒤 삭제해 주세요." }, { status: 409 });
      }
    }

    const master = () => admin.schema("public").from("coupon_master");
    let result = await master().delete().eq("coupon_code", id).select("coupon_code");
    const stopped = result.error?.code === "23503"; // 발급 이력이 참조 중
    if (stopped) result = await master().update({ is_active: false }).eq("coupon_code", id).select("coupon_code");
    if (result.error) throw result.error;
    if (!result.data?.length) return Response.json({ success: false, error: "이미 삭제된 쿠폰입니다." }, { status: 404 });

    // 생일 자동발급에 걸려 있던 쿠폰이면 자동발급도 끈다
    const { error: settingError } = await admin
      .from("system_settings")
      .delete()
      .eq("key", "birthday_coupon_template_id")
      .eq("value", JSON.stringify(id));
    if (settingError) throw settingError;

    return Response.json({ success: true, stopped });
  } catch (err) {
    console.error("[DELETE /api/admin/coupons/templates/[id]] Error:", err);
    return Response.json({ success: false, error: "쿠폰 삭제에 실패했습니다." }, { status: 500 });
  }
}
