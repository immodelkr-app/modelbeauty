import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { parseActivity, saveChannels } from "@/lib/external-activity";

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
    const [acts, channels, orders, crews, vendors, streams] = await Promise.all([
      admin.from("crew_external_activities").select("*").order("scheduled_at", { ascending: false }),
      admin.from("crew_external_activity_channels").select("*"),
      admin
        .from("external_live_orders")
        .select("submitted_at, crew_label, broadcast_date, product_name, quantity_text, quantity, option_text, unit_price, total, paid, shipped, synced_at")
        .order("submitted_at", { ascending: true })
        .limit(20000),
      admin.from("live_crews").select("id, name, nickname").order("created_at"),
      admin.from("vendors").select("id, name, is_active").order("name"),
      admin.from("live_streams").select("id, title, scheduled_at, viewer_count").order("created_at", { ascending: false }).limit(200),
    ]);
    const error = acts.error ?? channels.error ?? orders.error ?? crews.error ?? vendors.error ?? streams.error;
    if (error) throw error;

    // 모델뷰티 앱 라이브와 연결된 채널: 결제완료 주문(배송비 제외)·시청자 수를 자동 계산
    const linkedIds = [...new Set((channels.data ?? []).map((c) => c.live_stream_id).filter(Boolean))] as string[];
    const appSales = new Map<string, number>();
    if (linkedIds.length) {
      const { data: appOrders, error: oErr } = await admin
        .from("orders")
        .select("live_stream_id, total_amount, shipping_fee")
        .in("live_stream_id", linkedIds)
        .eq("payment_status", "paid");
      if (oErr) throw oErr;
      for (const o of appOrders ?? []) {
        appSales.set(o.live_stream_id, (appSales.get(o.live_stream_id) ?? 0) + Math.max(0, (o.total_amount ?? 0) - (o.shipping_fee ?? 0)));
      }
    }
    const viewersOf = new Map((streams.data ?? []).map((s) => [s.id, s.viewer_count ?? 0]));
    const channelRows = (channels.data ?? []).map((c) => ({
      ...c,
      auto_sales: c.live_stream_id ? appSales.get(c.live_stream_id) ?? 0 : null,
      auto_views: c.live_stream_id ? viewersOf.get(c.live_stream_id) ?? null : null,
    }));

    return NextResponse.json({
      success: true,
      data: {
        activities: (acts.data ?? []).map((a) => ({ ...a, channels: channelRows.filter((c) => c.activity_id === a.id) })),
        orders: orders.data ?? [],
        crews: crews.data ?? [],
        vendors: vendors.data ?? [],
        streams: (streams.data ?? []).map(({ id, title, scheduled_at }) => ({ id, title, scheduled_at })),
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
    const { data, channels, error: invalid } = parseActivity(await request.json());
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { data: row, error } = await admin.from("crew_external_activities").insert(data).select("id").single();
    if (error) throw error;
    try {
      await saveChannels(admin, row.id, channels);
    } catch (e) {
      await admin.from("crew_external_activities").delete().eq("id", row.id); // 채널 없는 반쪽 방송을 남기지 않음
      throw e;
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/admin/external-activities]", error);
    return NextResponse.json({ success: false, error: "등록에 실패했습니다." }, { status: 500 });
  }
}
