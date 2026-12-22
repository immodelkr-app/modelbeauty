// ============================================================
// POST /api/admin/trials/[id]/publish-results — 결과 발표 (구성형 모집: 오디션 등)
// body: { announcementTitle, announcementBody, sendPush }
//
// 1) 지금 상태(status)를 지원자에게 공개되는 결과(published_status)로 복사한다.
//    → 발표 전에는 어드민이 상태를 바꿔도 지원자에게 보이지 않는다.
// 2) 공고 페이지에 발표 공지(제목·본문)를 올린다.
// 3) sendPush면 지원자 전원에게 앱 푸시를 보낸다 (공고 페이지로 이동).
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";
import type { RecruitSettings } from "@/lib/recruit-form";

export const maxDuration = 60;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id: campaignId } = await params;
    const body = await request.json();
    const announcementTitle = String(body.announcementTitle ?? "").trim().slice(0, 100);
    const announcementBody = String(body.announcementBody ?? "").trim().slice(0, 2000);
    if (!announcementTitle) {
      return NextResponse.json({ success: false, error: "발표 공지 제목을 입력해주세요." }, { status: 400 });
    }

    const admin = createSupabaseAdmin();
    const { data: campaign, error: campaignError } = await admin
      .from("trial_campaigns")
      .select("title, form_fields, settings")
      .eq("id", campaignId)
      .single();
    if (campaignError || !campaign) {
      return NextResponse.json({ success: false, error: "모집을 찾을 수 없습니다." }, { status: 404 });
    }
    if (!campaign.form_fields) {
      return NextResponse.json({ success: false, error: "결과 발표는 오디션 등 구성형 모집에서만 쓸 수 있습니다." }, { status: 400 });
    }

    const { data: apps, error: appsError } = await admin
      .from("trial_applications")
      .select("status, master_user_id")
      .eq("campaign_id", campaignId);
    if (appsError) throw appsError;

    // 상태별로 한 번씩: published_status = status
    const statuses = Array.from(new Set((apps ?? []).map((a) => a.status as string)));
    for (const s of statuses) {
      const { error } = await admin
        .from("trial_applications")
        .update({ published_status: s })
        .eq("campaign_id", campaignId)
        .eq("status", s);
      if (error) throw error;
    }

    const settings: RecruitSettings = { ...(campaign.settings ?? {}), announcementTitle, announcementBody };
    const { error: updateError } = await admin
      .from("trial_campaigns")
      .update({ settings, results_published_at: new Date().toISOString() })
      .eq("id", campaignId);
    if (updateError) throw updateError;

    const push = { targetCount: 0, successCount: 0, failureCount: 0, error: null as string | null };
    if (body.sendPush) {
      try {
        const userIds = Array.from(new Set((apps ?? []).map((a) => a.master_user_id as string)));
        const { data: tokenRows } = userIds.length
          ? await admin.from("push_tokens").select("fcm_token").in("master_user_id", userIds).eq("is_active", true)
          : { data: [] as { fcm_token: string }[] };
        const tokens = Array.from(new Set((tokenRows ?? []).map((r) => r.fcm_token)));
        push.targetCount = tokens.length;
        const results = await sendPushToTokens(tokens, {
          title: `📢 ${campaign.title}`,
          body: `${announcementTitle} — 앱에서 내 결과를 확인해주세요.`,
          linkUrl: `/trials/${campaignId}`,
        });
        push.successCount = results.filter((r) => r.success).length;
        push.failureCount = results.length - push.successCount;
      } catch (err) {
        console.error("[publish-results] push error:", err);
        push.error = err instanceof Error ? err.message : "푸시 발송 실패";
      }
    }

    return NextResponse.json({ success: true, applicantCount: apps?.length ?? 0, push });
  } catch (err) {
    console.error("[POST /api/admin/trials/[id]/publish-results]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
