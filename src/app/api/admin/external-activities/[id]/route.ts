import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { optInt, parseActivity, saveChannels } from "@/lib/external-activity";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH /api/admin/external-activities/[id] - 외부 활동 수정 (전체 필드) */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const body = await request.json();
    const { data, channels, error: invalid } = parseActivity(body);
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });
    const vendor_payout = optInt(body.vendor_payout);
    if (vendor_payout === undefined) return NextResponse.json({ success: false, error: "업체 지급액은 0 이상의 숫자로 입력해주세요." }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { data: rows, error } = await admin.from("crew_external_activities").update({ ...data, vendor_payout }).eq("id", id).select("id");
    if (error) throw error;
    if (!rows?.length) return NextResponse.json({ success: false, error: "방송을 찾을 수 없습니다." }, { status: 404 });
    await saveChannels(admin, id, channels);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/admin/external-activities/[id]]", error);
    return NextResponse.json({ success: false, error: "수정에 실패했습니다." }, { status: 500 });
  }
}

/** DELETE /api/admin/external-activities/[id] - 외부 활동 삭제 */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    const { error } = await admin.from("crew_external_activities").delete().eq("id", id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/admin/external-activities/[id]]", error);
    return NextResponse.json({ success: false, error: "삭제에 실패했습니다." }, { status: 500 });
  }
}
