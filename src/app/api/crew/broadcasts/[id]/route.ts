import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { getCrew } from "@/lib/auth-crew";
import { parseResults } from "@/lib/external-activity";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/crew/broadcasts/[id] - 크루가 본인 방송의 채널별 매출·조회수 입력
 * 채널 추가/삭제, 앱 라이브 연결 채널(자동 집계)은 수정 불가 — 관리자만.
 */
export async function PUT(request: NextRequest, { params }: Ctx) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const { id } = await params;
    const { results, error: invalid } = parseResults(await request.json());
    if (!results) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { data: act, error } = await admin
      .from("crew_external_activities")
      .select("id, status, crew_ids, channels:crew_external_activity_channels(platform, live_stream_id)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!act || !(act.crew_ids ?? []).includes(crew.id)) return NextResponse.json({ success: false, error: "본인 방송만 입력할 수 있습니다." }, { status: 404 });
    if (act.status === "canceled") return NextResponse.json({ success: false, error: "취소된 방송입니다." }, { status: 400 });

    const editable = new Set((act.channels ?? []).filter((c) => !c.live_stream_id).map((c) => c.platform));
    for (const r of results) {
      if (!editable.has(r.platform)) return NextResponse.json({ success: false, error: "입력할 수 없는 채널입니다." }, { status: 400 });
    }
    for (const r of results) {
      const { error: uErr } = await admin
        .from("crew_external_activity_channels")
        .update({ sales: r.sales, views: r.views })
        .eq("activity_id", id)
        .eq("platform", r.platform);
      if (uErr) throw uErr;
    }
    if (act.status === "scheduled") {
      const { error: sErr } = await admin.from("crew_external_activities").update({ status: "done" }).eq("id", id);
      if (sErr) throw sErr;
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PUT /api/crew/broadcasts/[id]]", error);
    return NextResponse.json({ success: false, error: "저장에 실패했습니다." }, { status: 500 });
  }
}
