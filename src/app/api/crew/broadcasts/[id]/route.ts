import { NextRequest, NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { syncAppLive } from "@/lib/app-live";
import { getCrew } from "@/lib/auth-crew";
import { parseReport, crewScheduleInput, findConflict, isConfirmed, parseCover, saveChannels, slotText, withAppLive } from "@/lib/external-activity";
import { notifyAdminsOfRequest, notifyVendorOfCrewChange } from "@/lib/crew-notify";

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
    if (!isConfirmed(act.status)) return NextResponse.json({ success: false, error: "확정된 방송만 결과를 기재할 수 있습니다." }, { status: 400 });

    const editable = new Set((act.channels ?? []).filter((c) => !c.live_stream_id && c.platform !== "modelbeauty").map((c) => c.platform));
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
        ...(report.url === undefined ? {} : { url: report.url }),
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
 * 승인 대기·반려·예정 상태만 가능. 확정된 방송의 시간을 바꾸거나 반려된 신청을 고치면 다시 승인 대기가 된다.
 * 출연 크루·구글폼 크루 이름은 그대로 유지 (공동 방송 구성은 관리자만).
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
      .select("id, status, scheduled_at, ended_at, crew_label, crew_ids, channels:crew_external_activity_channels(platform, live_stream_id, sales, views)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!act || !(act.crew_ids ?? []).includes(crew.id)) return NextResponse.json({ success: false, error: "본인 방송만 수정할 수 있습니다." }, { status: 404 });
    if (!["requested", "rejected", "scheduled"].includes(act.status)) return NextResponse.json({ success: false, error: "완료되거나 취소된 방송은 수정할 수 없습니다." }, { status: 400 });

    if (body?.cancel === true) {
      const { error: cErr } = await admin.from("crew_external_activities").update({ status: "canceled" }).eq("id", id).eq("status", act.status);
      if (cErr) throw cErr;
      await syncAppLive(admin, id, { status: "ended" }); // 취소한 방송이 앱에 예정으로 남지 않게
      await notifyVendorOfCrewChange(admin, id, act.crew_label);
      return NextResponse.json({ success: true });
    }

    // 입력칸은 분 단위라 초는 무시하고 비교
    const minute = (v: unknown) => (v ? Math.floor(Date.parse(String(v)) / 60_000) : null);
    const sameTime = minute(body?.scheduled_at) === minute(act.scheduled_at) && minute(body?.ended_at) === minute(act.ended_at);
    // 확정된 방송에 앱 라이브를 새로 추가하면 라이브 생성을 위해 다시 승인받는다
    const addsApp = Array.isArray(body?.platforms) && withAppLive(body.platforms).includes("modelbeauty") && !act.channels.some((c) => c.platform === "modelbeauty");
    const cover_image_url = parseCover(body?.cover_image_url);
    if (cover_image_url === undefined) return NextResponse.json({ success: false, error: "커버 사진을 다시 올려주세요." }, { status: 400 });
    const status = act.status === "scheduled" && sameTime && !addsApp ? "scheduled" : "requested";
    const { data, channels, error: invalid } = crewScheduleInput(body, { crew_label: act.crew_label, crew_ids: act.crew_ids, status }, act.channels ?? []);
    if (!data || !channels) return NextResponse.json({ success: false, error: invalid }, { status: 400 });

    if (status === "requested") {
      const conflict = await findConflict(admin, data, id);
      if (conflict) return NextResponse.json({ success: false, error: `${slotText(conflict)}은 이미 예약된 시간입니다. 다른 시간을 선택해주세요.` }, { status: 409 });
    }

    // 새로 승인받아야 하는 신청이면 신청 시각도 지금으로 (제목·메모만 고치면 순서 유지)
    const renewed = status === "requested" && (act.status !== "requested" || !sameTime);
    // 그 사이 관리자가 승인·반려했으면 덮어쓰지 않는다
    const { data: rows, error: uErr } = await admin.from("crew_external_activities").update({ ...data, cover_image_url, reject_reason: null, ...(renewed ? { requested_at: new Date().toISOString() } : {}) }).eq("id", id).eq("status", act.status).select("id");
    if (uErr) throw uErr;
    if (!rows?.length) return NextResponse.json({ success: false, error: "그 사이 방송 상태가 바뀌었습니다. 새로고침 후 다시 시도해주세요." }, { status: 409 });
    await saveChannels(admin, id, channels);
    if (status === "scheduled") {
      await syncAppLive(admin, id, { title: data.title, cover_image_url });
      await notifyVendorOfCrewChange(admin, id, act.crew_label); // 장소·브랜드만 바꾼 경우
    }
    if (renewed) await notifyAdminsOfRequest(admin, act.crew_label, data.title, slotText(data));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/crew/broadcasts/[id]]", error);
    return NextResponse.json({ success: false, error: "수정에 실패했습니다." }, { status: 500 });
  }
}
