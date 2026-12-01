import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { getCrew } from "@/lib/auth-crew";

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
      .select("id, crew_label, title, url, status, scheduled_at, ended_at, location_type, location_detail, vendor:vendors(name), channels:crew_external_activity_channels(platform, live_stream_id, sales, views)")
      .contains("crew_ids", [crew.id])
      .gte("scheduled_at", since)
      .order("scheduled_at", { ascending: true });
    if (error) throw error;

    const labels = [...new Set((acts ?? []).map((a) => a.crew_label))];
    const { data: orders, error: oErr } = labels.length
      ? await admin.from("external_live_orders").select("crew_label, broadcast_date, total, paid, shipped").in("crew_label", labels).gte("broadcast_date", since.slice(0, 10))
      : { data: [], error: null };
    if (oErr) throw oErr;

    const data = (acts ?? []).map((a) => {
      const mine = (orders ?? []).filter((o) => o.crew_label === a.crew_label && o.broadcast_date === kstDate(a.scheduled_at));
      return {
        ...a,
        orders: {
          count: mine.length,
          paidTotal: mine.reduce((t, o) => t + (o.paid ? o.total ?? 0 : 0), 0),
          unpaid: mine.filter((o) => !o.paid).length,
          unshipped: mine.filter((o) => o.paid && !o.shipped).length,
        },
      };
    });
    return NextResponse.json({ success: true, data: { crew: { name: crew.name, nickname: crew.nickname }, broadcasts: data } });
  } catch (error) {
    console.error("[GET /api/crew/broadcasts]", error);
    return NextResponse.json({ success: false, error: "방송 정보를 불러올 수 없습니다." }, { status: 500 });
  }
}
