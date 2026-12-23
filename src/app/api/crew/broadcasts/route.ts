import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { getCrew, crewLabels } from "@/lib/auth-crew";
import { CONFIRMED_STATUSES, crewScheduleInput, findConflict, isOrderOf, parseCover, saveChannels, slotText } from "@/lib/external-activity";
import { notifyAdminsOfRequest } from "@/lib/crew-notify";
import { kstDate, settlementOf, toSheetRows, withholdingOf } from "@/lib/live-order-sheet";
import { crewOrderLinks, liveHost, loadFormOrders } from "@/lib/live-form-orders";


/**
 * GET /api/crew/broadcasts - 로그인한 크루 본인이 출연하는 방송(최근 63일 + 예정 — 크루 홈의 지난달 합계가 항상 온전하도록 두 달치)
 * 고객 개인정보는 시트 동기화 단계에서부터 없으므로 주문은 건수·금액 집계만 내려준다.
 */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const admin = createSupabaseAdmin();
    const since = new Date(Date.now() - 63 * 86400_000).toISOString();
    const { data: acts, error } = await admin
      .from("crew_external_activities")
      .select("id, crew_label, crew_ids, crew_rate, house_rate, withhold_tax, title, url, status, reject_reason, memo, report_note, reported_at, scheduled_at, ended_at, location_type, location_detail, vendor_id, cover_image_url, vendor:vendors(name), channels:crew_external_activity_channels(platform, live_stream_id, views, live_stream:live_streams(status))")
      .contains("crew_ids", [crew.id])
      .gte("scheduled_at", since)
      .order("scheduled_at", { ascending: true });
    if (error) throw error;

    // 이름 표기("…라이브" 유무)가 달라도 맞추려고 기간으로만 가져와 isOrderOf로 거른다
    const { data: orders, error: oErr } = acts?.length
      ? await admin.from("external_live_orders").select("crew_label, broadcast_date, unit_price, total, paid, shipped").gte("broadcast_date", since.slice(0, 10))
      : { data: [], error: null };
    if (oErr) throw oErr;
    const allOrders = [...(orders ?? []), ...toSheetRows(await loadFormOrders(admin, (acts ?? []).map((a) => a.id)))];

    const data = (acts ?? []).map(({ crew_ids, crew_rate, house_rate, withhold_tax, ...a }) => {
      const mine = allOrders.filter((o) => isOrderOf(o, a, kstDate(a.scheduled_at)));
      // 총 판매가·입금 총액·업체 지급액·아임모델 수익은 크루에게 내려주지 않는다
      // 크루매출 = 판매가 × 총 수수료율(크루+아임모델). 아임모델 비율이 미입력이면 총율을 몰라 null
      const feeRate = crew_rate != null && house_rate != null ? Number(crew_rate) + Number(house_rate) : 0;
      const { sale, each } = settlementOf(mine, { crewRate: crew_rate, houseRate: null, crewCount: crew_ids.length, payout: null });
      return {
        ...a,
        isLiveHost: liveHost(crew_ids) === crew.id,
        orders: {
          count: mine.length,
          hasSales: sale > 0,
          crewSales: feeRate > 0 ? Math.round((sale * feeRate) / 100) : null,
          myFee: each != null ? { amount: each, tax: withholdingOf(each, withhold_tax), joint: crew_ids.length > 1, share: feeRate > 0 ? (crew_rate / crew_ids.length / feeRate) * 100 : null } : null,
          unpaid: mine.filter((o) => !o.paid).length,
          unshipped: mine.filter((o) => o.paid && !o.shipped).length,
        },
      };
    });
    const [labelList, orderLinks, vendors, busy] = await Promise.all([
      crewLabels(admin, crew),
      crewOrderLinks(admin, crew),
      admin.from("vendors").select("id, name").eq("is_active", true).order("name"),
      // 신청 화면에 보여줄 이미 찬 시간대 (전체 크루, 어제 이후)
      admin.from("crew_external_activities").select("id, crew_label, scheduled_at, ended_at, status").in("status", [...CONFIRMED_STATUSES, "requested"]).gte("scheduled_at", new Date(Date.now() - 86400_000).toISOString()).order("scheduled_at"),
    ]);
    if (vendors.error) throw vendors.error;
    if (busy.error) throw busy.error;
    return NextResponse.json({ success: true, data: { crew: { name: crew.name, nickname: crew.nickname }, broadcasts: data, labels: labelList, orderLinks, vendors: vendors.data ?? [], busy: busy.data ?? [] } });
  } catch (error) {
    console.error("[GET /api/crew/broadcasts]", error);
    return NextResponse.json({ success: false, error: "방송 정보를 불러올 수 없습니다." }, { status: 500 });
  }
}

/** POST /api/crew/broadcasts - 크루가 본인 방송 일정 신청 → 관리자 승인 후 확정 (출연 크루 = 같은 이름의 직전 방송과 동일, 없으면 본인 1명) */
export async function POST(request: NextRequest) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const body = await request.json();
    const admin = createSupabaseAdmin();
    const labels = await crewLabels(admin, crew);
    const crew_label = labels.includes(String(body?.crew_label ?? "")) ? String(body.crew_label) : crew.nickname.trim();

    // 공동 방송 이름(핸썸한수다 라이브 등)을 고르면 함께 나온 크루도 출연자로 → 매출 5:5 분배
    const { data: prev, error: pErr } = await admin
      .from("crew_external_activities")
      .select("crew_ids")
      .eq("crew_label", crew_label)
      .contains("crew_ids", [crew.id])
      .neq("status", "canceled")
      .order("scheduled_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (pErr) throw pErr;
    // 삭제된 크루는 새 방송의 출연자(매출 분배 대상)에서 뺀다
    const { data: active, error: aErr } = await admin.from("live_crews").select("id").in("id", prev?.crew_ids ?? [crew.id]).is("deleted_at", null);
    if (aErr) throw aErr;

    const { data, channels, error: invalid } = crewScheduleInput(body, { crew_label, crew_ids: active.map((c) => c.id), status: "requested" });
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });
    const cover_image_url = parseCover(body?.cover_image_url);
    if (cover_image_url === undefined) return NextResponse.json({ success: false, error: "커버 사진을 다시 올려주세요." }, { status: 400 });
    const conflict = await findConflict(admin, data);
    if (conflict) return NextResponse.json({ success: false, error: `${slotText(conflict)}은 이미 예약된 시간입니다. 다른 시간을 선택해주세요.` }, { status: 409 });

    const { data: row, error } = await admin.from("crew_external_activities").insert({ ...data, cover_image_url, requested_at: new Date().toISOString() }).select("id").single();
    if (error) throw error;
    try {
      await saveChannels(admin, row.id, channels);
    } catch (e) {
      await admin.from("crew_external_activities").delete().eq("id", row.id);
      throw e;
    }
    await notifyAdminsOfRequest(admin, crew_label, data.title, slotText(data));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/crew/broadcasts]", error);
    return NextResponse.json({ success: false, error: "일정 등록에 실패했습니다." }, { status: 500 });
  }
}
