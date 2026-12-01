import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { getCrew } from "@/lib/auth-crew";
import { parseReport, crewScheduleInput, saveChannels } from "@/lib/external-activity";

type Ctx = { params: Promise<{ id: string }> };

/**
 * PUT /api/crew/broadcasts/[id] - 크루의 방송 후 기재: 실제 시작·종료, 채널별 조회수, 특이사항
 * 매출은 크루가 넣지 않는다. 채널 추가/삭제, 앱 라이브 연결 채널(자동 집계)은 수정 불가 — 관리자만.
 * 기재(수정 포함)할 때마다 관리자 "확인" 표시가 다시 켜진다.
 */
export async function PUT(request: NextRequest, { params }: Ctx) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const { id } = await params;
    const { report, error: invalid } = parseReport(await request.json());
    if (!report) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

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
    for (const r of report.views) {
      if (!editable.has(r.platform)) return NextResponse.json({ success: false, error: "입력할 수 없는 채널입니다." }, { status: 400 });
    }
    for (const r of report.views) {
      const { error: uErr } = await admin
        .from("crew_external_activity_channels")
        .update({ views: r.views })
        .eq("activity_id", id)
        .eq("platform", r.platform);
      if (uErr) throw uErr;
    }
    const { error: sErr } = await admin
      .from("crew_external_activities")
      .update({
        scheduled_at: report.scheduled_at,
        ended_at: report.ended_at,
        report_note: report.note,
        reported_at: new Date().toISOString(),
        report_checked_at: null,
        ...(act.status === "scheduled" ? { status: "done" } : {}),
      })
      .eq("id", id);
    if (sErr) throw sErr;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PUT /api/crew/broadcasts/[id]]", error);
    return NextResponse.json({ success: false, error: "저장에 실패했습니다." }, { status: 500 });
  }
}

/**
 * PATCH /api/crew/broadcasts/[id] - 크루가 본인 방송 일정 수정 또는 취소({ cancel: true })
 * 예정 상태만 가능. 출연 크루·구글폼 크루 이름은 그대로 유지 (공동 방송 구성은 관리자만).
 */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;

  try {
    const { id } = await params;
    const body = await request.json();
    const admin = createSupabaseAdmin();
    const { data: act, error } = await admin
      .from("crew_external_activities")
      .select("id, status, crew_label, crew_ids, channels:crew_external_activity_channels(platform, live_stream_id, sales, views)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!act || !(act.crew_ids ?? []).includes(crew.id)) return NextResponse.json({ success: false, error: "본인 방송만 수정할 수 있습니다." }, { status: 404 });
    if (act.status !== "scheduled") return NextResponse.json({ success: false, error: "예정 상태인 방송만 수정할 수 있습니다." }, { status: 400 });

    if (body?.cancel === true) {
      const { error: cErr } = await admin.from("crew_external_activities").update({ status: "canceled" }).eq("id", id);
      if (cErr) throw cErr;
      return NextResponse.json({ success: true });
    }

    const { data, channels, error: invalid } = crewScheduleInput(body, { crew_label: act.crew_label, crew_ids: act.crew_ids, status: "scheduled" }, act.channels ?? []);
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    const { error: uErr } = await admin.from("crew_external_activities").update(data).eq("id", id);
    if (uErr) throw uErr;
    await saveChannels(admin, id, channels);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/crew/broadcasts/[id]]", error);
    return NextResponse.json({ success: false, error: "수정에 실패했습니다." }, { status: 500 });
  }
}
