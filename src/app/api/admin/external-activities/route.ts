import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { parseActivity } from "@/lib/external-activity";

/**
 * GET /api/admin/external-activities
 * 외부 활동 일정 + 시트 주문 미러 + 크루 목록을 한 번에 반환 (집계는 화면에서)
 * shortcut: 시트 주문 전체를 내려준다 — 수만 건으로 늘면 기간 필터/DB 집계로 바꿀 것
 */
export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const admin = createSupabaseAdmin();
    const [acts, orders, crews] = await Promise.all([
      admin.from("crew_external_activities").select("*").order("scheduled_at", { ascending: false }),
      admin
        .from("external_live_orders")
        .select("submitted_at, crew_label, broadcast_date, product_name, quantity_text, quantity, option_text, unit_price, total, paid, shipped, synced_at")
        .order("submitted_at", { ascending: true })
        .limit(20000),
      admin.from("live_crews").select("id, name, nickname").order("created_at"),
    ]);
    const error = acts.error ?? orders.error ?? crews.error;
    if (error) throw error;

    return NextResponse.json({
      success: true,
      data: {
        activities: acts.data ?? [],
        orders: orders.data ?? [],
        crews: crews.data ?? [],
        lastSyncedAt: orders.data?.[0]?.synced_at ?? null,
      },
    });
  } catch (error) {
    console.error("[GET /api/admin/external-activities]", error);
    return NextResponse.json({ success: false, error: "외부 활동을 불러올 수 없습니다." }, { status: 500 });
  }
}

/** POST /api/admin/external-activities - 외부 활동 등록 */
export async function POST(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { data, error: invalid } = parseActivity(await request.json());
    if (!data) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { error } = await admin.from("crew_external_activities").insert(data);
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/admin/external-activities]", error);
    return NextResponse.json({ success: false, error: "등록에 실패했습니다." }, { status: 500 });
  }
}
