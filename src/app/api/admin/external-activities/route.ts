import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { mobileOf } from "@/lib/crew-notify";
import { depositBalances, depositError } from "@/lib/vendor-deposit";
import { loadFormOrders } from "@/lib/live-form-orders";
import { CREW_BONUS_KEY, CREW_RATES_DEFAULT, CREW_RATES_KEY, parseRates, toSheetRows } from "@/lib/live-order-sheet";
import { hasAppResult, loadLocationNames, matchAppStreams, parseActivity, parseTerms, saveChannels } from "@/lib/external-activity";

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
    const [acts, channels, orders, crews, vendors, streams, streamCrews, streamProducts, formOrders, deposits, locationNames, rates, bonus] = await Promise.all([
      admin.from("crew_external_activities").select("*").order("scheduled_at", { ascending: false }),
      admin.from("crew_external_activity_channels").select("*"),
      admin
        .from("external_live_orders")
        .select("submitted_at, crew_label, broadcast_date, product_name, quantity_text, quantity, option_text, unit_price, total, paid, shipped, synced_at")
        .order("submitted_at", { ascending: true })
        .limit(20000),
      admin.from("live_crews").select("id, name, nickname, deleted_at").order("created_at"),
      admin.from("vendors").select("id, name, is_active, default_cost_type, default_cost_rate, issues_tax_invoice, supply_vat_included, solo_cash_rate, solo_card_rate, contact_phone").order("name"),
      admin.from("live_streams").select("id, title, status, scheduled_at, started_at, ended_at, created_at, viewer_count").order("created_at", { ascending: false }).limit(500),
      admin.from("live_stream_crews").select("stream_id, crew_id"),
      admin.from("live_stream_products").select("stream_id, product:products(vendor_id)"),
      loadFormOrders(admin),
      depositBalances(admin),
      loadLocationNames(admin),
      admin.from("system_settings").select("value").eq("key", CREW_RATES_KEY).maybeSingle(),
      admin.from("system_settings").select("value").eq("key", CREW_BONUS_KEY).maybeSingle(),
    ]);
    const error = acts.error ?? channels.error ?? orders.error ?? crews.error ?? vendors.error ?? streams.error ?? streamCrews.error ?? streamProducts.error ?? rates.error ?? bonus.error;
    if (error) throw error;

    // 아임모델 라이브 앱 방송: 결제완료 주문(배송비 제외)·시청자 수를 자동 계산
    const streamIds = (streams.data ?? []).map((s) => s.id);
    const appSales = new Map<string, number>();
    const appShip = new Map<string, { count: number; fee: number }>(); // 택배건수 = 결제완료 주문 수
    if (streamIds.length) {
      const { data: appOrders, error: oErr } = await admin
        .from("orders")
        .select("live_stream_id, total_amount, shipping_fee")
        .in("live_stream_id", streamIds)
        .eq("payment_status", "paid");
      if (oErr) throw oErr;
      for (const o of appOrders ?? []) {
        appSales.set(o.live_stream_id, (appSales.get(o.live_stream_id) ?? 0) + Math.max(0, (o.total_amount ?? 0) - (o.shipping_fee ?? 0)));
        const ship = appShip.get(o.live_stream_id) ?? { count: 0, fee: 0 };
        appShip.set(o.live_stream_id, { count: ship.count + 1, fee: ship.fee + (o.shipping_fee ?? 0) });
      }
    }
    const viewersOf = new Map((streams.data ?? []).map((s) => [s.id, s.viewer_count ?? 0]));
    const channelRows = (channels.data ?? []).map((c) => ({
      ...c,
      auto_sales: c.live_stream_id ? appSales.get(c.live_stream_id) ?? 0 : null,
      auto_views: c.live_stream_id ? viewersOf.get(c.live_stream_id) ?? null : null,
      auto_ship: c.live_stream_id ? appShip.get(c.live_stream_id) ?? null : null,
    }));

    // 방송 관리에 등록(연결)되지 않은 앱 라이브는 "내부 방송"으로 자동 포함 — 읽기 전용, id 앞에 app: 표시
    const linked = new Set(channelRows.map((c) => c.live_stream_id).filter(Boolean));
    const unlinked = (streams.data ?? []).filter((s) => !linked.has(s.id)).map((s) => ({
      ...s,
      start: s.started_at ?? s.scheduled_at ?? s.created_at,
      crew_ids: (streamCrews.data ?? []).filter((c) => c.stream_id === s.id).map((c) => c.crew_id),
    }));
    const appChannel = (s: { id: string; viewer_count: number | null }) => ({ platform: "modelbeauty", live_stream_id: s.id, sales: null, views: null, auto_sales: appSales.get(s.id) ?? 0, auto_views: s.viewer_count ?? 0, auto_ship: appShip.get(s.id) ?? null });
    // 동시 송출한 앱 라이브는 별도 행 대신 그 방송의 앱 채널로 합친다 (DB에는 관리자가 방송을 수정·저장할 때 연결이 남음)
    const matched = matchAppStreams(unlinked, (acts.data ?? []).map((a) => ({ ...a, hasApp: hasAppResult(channelRows.filter((c) => c.activity_id === a.id)) })));
    for (const s of unlinked) {
      const activity_id = matched.get(s.id);
      if (!activity_id) continue;
      const row = { ...appChannel(s), activity_id };
      const empty = channelRows.findIndex((c) => c.activity_id === activity_id && c.platform === "modelbeauty"); // 크루가 고르기만 한 앱 채널
      if (empty >= 0) channelRows[empty] = row;
      else channelRows.push(row);
    }

    const internal = unlinked
      .filter((s) => !matched.has(s.id))
      .map((s) => {
        const { start } = s;
        const vendorIds = [...new Set((streamProducts.data ?? []).filter((p: any) => p.stream_id === s.id).map((p: any) => p.product?.vendor_id).filter(Boolean))];
        return {
          id: `app:${s.id}`,
          source: "internal",
          crew_label: "아임모델 라이브 앱 방송",
          crew_ids: s.crew_ids,
          vendor_id: vendorIds.length === 1 ? vendorIds[0] : null,
          location_type: "app",
          location_detail: null,
          scheduled_at: start,
          ended_at: s.ended_at && Date.parse(s.ended_at) > Date.parse(start) ? s.ended_at : null,
          title: s.title,
          url: null,
          status: s.status === "ended" ? "done" : "scheduled",
          memo: null,
          channels: [appChannel(s)],
        };
      });

    return NextResponse.json({
      success: true,
      data: {
        activities: [...(acts.data ?? []).map((a) => ({ ...a, source: "registered", channels: channelRows.filter((c) => c.activity_id === a.id) })), ...internal],
        orders: [...(orders.data ?? []), ...toSheetRows(formOrders)],
        crews: crews.data ?? [],
        vendors: (vendors.data ?? []).map(({ contact_phone, ...v }) => ({ ...v, can_sms: !!mobileOf(contact_phone) })),
        deposits,
        locationNames,
        rates: parseRates(rates.data?.value) ?? CREW_RATES_DEFAULT,
        bonusRules: bonus.data?.value ?? [],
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
    const body = await request.json();
    const { data, channels, error: invalid } = parseActivity(body);
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });
    const { terms, error: badTerms } = parseTerms(body);
    if (!terms) return NextResponse.json({ success: false, error: badTerms }, { status: 400 });

    const admin = createSupabaseAdmin();
    const badDeposit = await depositError(admin, data, terms);
    if (badDeposit) return NextResponse.json({ success: false, error: badDeposit }, { status: 400 });
    const { data: row, error } = await admin.from("crew_external_activities").insert({ ...data, ...terms }).select("id").single();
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
