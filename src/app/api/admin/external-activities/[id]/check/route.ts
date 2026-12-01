import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

/** POST /api/admin/external-activities/[id]/check - 크루가 기재한 방송 결과·특이사항 "확인" 처리 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { error } = await createSupabaseAdmin()
      .from("crew_external_activities")
      .update({ report_checked_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/admin/external-activities/[id]/check]", error);
    return NextResponse.json({ success: false, error: "확인 처리에 실패했습니다." }, { status: 500 });
  }
}
