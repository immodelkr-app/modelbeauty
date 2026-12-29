import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { ensureAppLive } from "@/lib/app-live";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { notifyCrews, notifyVendor, CREW_HOME_URL } from "@/lib/crew-notify";
import { findConflict, slotText } from "@/lib/external-activity";

/**
 * POST /api/admin/external-activities/[id]/review - 크루 방송 신청 승인/반려
 * body: { approve: boolean, reason?: string, updated_at: string }
 * updated_at = 관리자가 화면에서 본 시점. 그 사이 크루가 내용을 바꿨으면 처리하지 않는다.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const body = await request.json();
    const approve = body?.approve;
    const reason = String(body?.reason ?? "").trim();
    if (typeof approve !== "boolean") return NextResponse.json({ success: false, error: "승인 또는 반려를 선택해주세요." }, { status: 400 });
    if (!approve && (!reason || reason.length > 500)) return NextResponse.json({ success: false, error: "반려 사유를 입력해주세요. (500자 이내)" }, { status: 400 });

    const admin = createSupabaseAdmin();
    const { data: act, error } = await admin.from("crew_external_activities").select("title, crew_ids, scheduled_at, ended_at, status").eq("id", id).maybeSingle();
    if (error) throw error;
    if (act?.status !== "requested") return NextResponse.json({ success: false, error: "승인 대기 중인 신청이 아닙니다. 새로고침해주세요." }, { status: 409 });

    if (approve) {
      // shortcut: 검사와 저장이 한 트랜잭션이 아님, 여러 관리자가 동시에 승인하게 되면 DB 함수로 옮길 것
      const conflict = await findConflict(admin, act, id);
      if (conflict) return NextResponse.json({ success: false, error: `${slotText(conflict)}에 확정된 방송(${conflict.crew_label})과 겹쳐 승인할 수 없습니다.` }, { status: 409 });
    }

    const { data: rows, error: uErr } = await admin
      .from("crew_external_activities")
      .update(approve ? { status: "scheduled", reject_reason: null } : { status: "rejected", reject_reason: reason })
      .eq("id", id)
      .eq("status", "requested")
      .eq("updated_at", String(body?.updated_at ?? ""))
      .select("id");
    if (uErr) throw uErr;
    if (!rows?.length) return NextResponse.json({ success: false, error: "그 사이 신청 내용이 바뀌었습니다. 새로고침 후 다시 확인해주세요." }, { status: 409 });

    // 승인과 동시에 앱 라이브 생성. 실패해도 승인은 유지하고 관리자에게 직접 만들라고 알린다
    let live: "none" | "ready" | "failed" = "none";
    if (approve) {
      live = await ensureAppLive(admin, id).catch((e) => {
        console.error("[review] 앱 라이브 생성 실패:", id, e);
        return "failed" as const;
      });
    }

    // 알림 실패가 승인 자체를 되돌리지 않도록 분리
    let notified = { sent: 0, total: act.crew_ids?.length ?? 0 };
    try {
      notified = await notifyCrews(admin, act.crew_ids ?? [], "push", {
        title: approve ? "방송 일정이 확정되었습니다" : "방송 신청이 반려되었습니다",
        body: approve ? `"${act.title}" ${slotText(act)}` : `"${act.title}" 사유: ${reason}`,
        linkUrl: CREW_HOME_URL,
      });
    } catch (e) {
      console.error("[review] 크루 알림 실패:", e);
    }
    // 반려면 이미 확정 안내를 받은 업체에만 취소 문자가 간다
    const vendor = await notifyVendor(admin, id, approve ? "approve" : "update");
    return NextResponse.json({ success: true, data: { ...notified, live, vendor } });
  } catch (error) {
    console.error("[POST /api/admin/external-activities/[id]/review]", error);
    return NextResponse.json({ success: false, error: "처리에 실패했습니다." }, { status: 500 });
  }
}
