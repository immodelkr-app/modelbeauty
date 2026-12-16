import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { getCrew, crewLabels } from "@/lib/auth-crew";
import { crewScheduleInput, saveChannels } from "@/lib/external-activity";
import { settlementOf } from "@/lib/live-order-sheet";


// 시트 주문의 방송날짜는 한국 날짜 — 서버(UTC)에서도 KST로 맞춘다
const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);

/**
 * GET /api/crew/broadcasts - 로그인한 크루 본인이 출연하는 방송(최근 60일 + 예정)
 * 고객 개인정보는 시트 동기화 단계에서부터 없으므로 주문은 건수·금액 집계만 내려준다.
 */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const admin = createSupabaseAdmin();
    const since = new Date(Date.now() - 60 * 86400_000).toISOString();
    const { data: acts, error } = await admin
      .from("crew_external_activities")
      .select("id, crew_label, crew_ids, crew_rate, house_rate, title, url, status, memo, report_note, reported_at, scheduled_at, ended_at, location_type, location_detail, vendor_id, vendor:vendors(name), channels:crew_external_activity_channels(platform, live_stream_id, sales, views)")
      .contains("crew_ids", [crew.id])
      .gte("scheduled_at", since)
      .order("scheduled_at", { ascending: true });
    if (error) throw error;

    const labels = [...new Set((acts ?? []).map((a) => a.crew_label))];
    const { data: orders, error: oErr } = labels.length
      ? await admin.from("external_live_orders").select("crew_label, broadcast_date, unit_price, total, paid, shipped").in("crew_label", labels).gte("broadcast_date", since.slice(0, 10))
      : { data: [], error: null };
    if (oErr) throw oErr;

    const data = (acts ?? []).map(({ crew_ids, crew_rate, house_rate, ...a }) => {
      const mine = (orders ?? []).filter((o) => o.crew_label === a.crew_label && o.broadcast_date === kstDate(a.scheduled_at));
      // 업체 지급액·아임모델 수익은 크루에게 내려주지 않는다
      // 크루매출 = 판매가 × 총 수수료율(크루+아임모델). 아임모델 비율이 미입력이면 총율을 몰라 null
      const feeRate = crew_rate != null && house_rate != null ? Number(crew_rate) + Number(house_rate) : 0;
      const { gross, sale, each } = settlementOf(mine, { crewRate: crew_rate, houseRate: null, crewCount: crew_ids.length, payout: null });
      return {
        ...a,
        orders: {
          count: mine.length,
          gross,
          sale,
          crewSales: feeRate > 0 ? Math.round((sale * feeRate) / 100) : null,
          myFee: each != null ? { amount: each, rate: crew_rate / crew_ids.length, totalRate: Number(crew_rate), share: feeRate > 0 ? (crew_rate / crew_ids.length / feeRate) * 100 : null } : null,
          unpaid: mine.filter((o) => !o.paid).length,
          unshipped: mine.filter((o) => o.paid && !o.shipped).length,
        },
      };
    });
    const [labelList, vendors] = await Promise.all([
      crewLabels(admin, crew),
      admin.from("vendors").select("id, name").eq("is_active", true).order("name"),
    ]);
    if (vendors.error) throw vendors.error;
    return NextResponse.json({ success: true, data: { crew: { name: crew.name, nickname: crew.nickname }, broadcasts: data, labels: labelList, vendors: vendors.data ?? [] } });
  } catch (error) {
    console.error("[GET /api/crew/broadcasts]", error);
    return NextResponse.json({ success: false, error: "방송 정보를 불러올 수 없습니다." }, { status: 500 });
  }
}

/** POST /api/crew/broadcasts - 크루가 본인 방송 일정 등록 (출연 크루 = 같은 이름의 직전 방송과 동일, 없으면 본인 1명) */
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

    const { data, channels, error: invalid } = crewScheduleInput(body, { crew_label, crew_ids: prev?.crew_ids ?? [crew.id], status: "scheduled" });
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const { data: row, error } = await admin.from("crew_external_activities").insert(data).select("id").single();
    if (error) throw error;
    try {
      await saveChannels(admin, row.id, channels);
    } catch (e) {
      await admin.from("crew_external_activities").delete().eq("id", row.id);
      throw e;
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/crew/broadcasts]", error);
    return NextResponse.json({ success: false, error: "일정 등록에 실패했습니다." }, { status: 500 });
  }
}
