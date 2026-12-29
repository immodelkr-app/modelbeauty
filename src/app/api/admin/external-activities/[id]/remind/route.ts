import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { CREW_NOTIFY_VIA, notifyCrews, notifyVendor, reportRequestMessage, upcomingMessage, type CrewNotifyVia } from "@/lib/crew-notify";
import { loadLocationNames, locationText, slotText } from "@/lib/external-activity";

/** POST /api/admin/external-activities/[id]/remind  body: { via: "push" | "kakao" | "sms" | "vendor" } - 출연 크루에게 시작 전이면 일정 안내, 지났으면 결과 기재 요청. vendor = 업체 담당자에게 일정 문자 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const via = (await request.json().catch(() => ({})))?.via as CrewNotifyVia | "vendor";
    if (via === "vendor") {
      const vendor = await notifyVendor(createSupabaseAdmin(), id, "resend");
      if (vendor.error || !vendor.sent) return NextResponse.json({ success: false, error: vendor.error ?? "보낼 일정이 없습니다. 브랜드와 방송 시각을 확인해주세요." }, { status: 400 });
      return NextResponse.json({ success: true, data: { sent: vendor.sent, total: vendor.sent } });
    }
    if (!CREW_NOTIFY_VIA.includes(via)) return NextResponse.json({ success: false, error: "발송 방법이 올바르지 않습니다." }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { data: act, error } = await admin.from("crew_external_activities").select("title, crew_ids, scheduled_at, ended_at, location_type, location_detail").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!act) return NextResponse.json({ success: false, error: "방송을 찾을 수 없습니다." }, { status: 404 });
    if (!act.crew_ids?.length) return NextResponse.json({ success: false, error: "연결된 크루가 없습니다. 수정에서 크루를 선택해주세요." }, { status: 400 });

    const msg = Date.parse(act.scheduled_at) > Date.now()
      ? upcomingMessage(act.title, slotText(act).split("~")[0], locationText(act.location_type, act.location_detail, await loadLocationNames(admin)))
      : reportRequestMessage(act.title);
    const data = await notifyCrews(admin, act.crew_ids, via, msg);
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    console.error("[POST /api/admin/external-activities/[id]/remind]", error);
    return NextResponse.json({ success: false, error: error?.message ?? "발송에 실패했습니다." }, { status: 500 });
  }
}
