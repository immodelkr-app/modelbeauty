// ============================================================
// PATCH /api/admin/trials/[id]/applicants/[applicantId] — 신청자 선정/반려 처리
// body: { status: "selected" | "rejected" }
// "selected" 처리 시 앱푸시 + 문자를 자동 발송한다.
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { sendPushToTokens } from "@/lib/fcm";
import { getMasterUser } from "@/lib/core-auth";
import { decryptText, getApplicationKey } from "@/lib/encryption";

/**
 * GET — 환불 계좌번호 전체 보기 (어드민이 "보기"를 눌렀을 때만)
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string; applicantId: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  const { id: campaignId, applicantId } = await params;
  const { data, error } = await createSupabaseAdmin()
    .from("trial_applications")
    .select("refund_bank, refund_account_enc, refund_holder")
    .eq("id", applicantId)
    .eq("campaign_id", campaignId)
    .single();
  if (error || !data) {
    return NextResponse.json({ success: false, error: "신청 내역을 찾을 수 없습니다." }, { status: 404 });
  }
  return NextResponse.json({
    success: true,
    data: { bank: data.refund_bank, account: decryptText(data.refund_account_enc ?? "", getApplicationKey()), holder: data.refund_holder },
  });
}

/** 구성형 모집 신청자 처리: { status? , depositConfirmed?, refunded?, videoReceived? } */
async function patchRecruitApplicant(
  campaignId: string,
  applicantId: string,
  body: Record<string, unknown>,
  stages: string[]
) {
  const update: Record<string, unknown> = {};
  if (body.status !== undefined) {
    if (typeof body.status !== "string" || !stages.includes(body.status)) {
      return NextResponse.json({ success: false, error: "진행 단계에 없는 상태입니다." }, { status: 400 });
    }
    update.status = body.status;
  }
  const stamp = (v: unknown) => (v ? new Date().toISOString() : null);
  if (body.depositConfirmed !== undefined) update.deposit_confirmed_at = stamp(body.depositConfirmed);
  if (body.refunded !== undefined) update.refunded_at = stamp(body.refunded);
  if (body.videoReceived !== undefined) update.video_received_at = stamp(body.videoReceived);
  if (Object.keys(update).length === 0) {
    return NextResponse.json({ success: false, error: "변경할 내용이 없습니다." }, { status: 400 });
  }

  const { data, error } = await createSupabaseAdmin()
    .from("trial_applications")
    .update(update)
    .eq("id", applicantId)
    .eq("campaign_id", campaignId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) return NextResponse.json({ success: false, error: "신청 내역을 찾을 수 없습니다." }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; applicantId: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id: campaignId, applicantId } = await params;
    const body = await request.json();
    const status = body.status;

    // 구성형 모집(오디션 등): 상태는 캠페인 단계 안에서만, 알림은 보내지 않는다 (결과 발표 버튼으로 공지).
    const { data: recruit } = await createSupabaseAdmin()
      .from("trial_campaigns")
      .select("form_fields, stages")
      .eq("id", campaignId)
      .single();
    if (recruit?.form_fields) {
      return patchRecruitApplicant(campaignId, applicantId, body, (recruit.stages ?? []) as string[]);
    }

    if (!["selected", "rejected"].includes(status)) {
      return NextResponse.json({ success: false, error: "status는 selected 또는 rejected여야 합니다." }, { status: 400 });
    }

    const admin = createSupabaseAdmin();

    const { data: application, error: appError } = await admin
      .from("trial_applications")
      .select("id, master_user_id, campaign_id")
      .eq("id", applicantId)
      .eq("campaign_id", campaignId)
      .single();
    if (appError || !application) {
      return NextResponse.json({ success: false, error: "신청 내역을 찾을 수 없습니다." }, { status: 404 });
    }

    const { data: campaign, error: campaignError } = await admin
      .from("trial_campaigns")
      .select("title, campaign_type")
      .eq("id", campaignId)
      .single();
    if (campaignError || !campaign) {
      return NextResponse.json({ success: false, error: "체험단을 찾을 수 없습니다." }, { status: 404 });
    }

    const updatePayload: Record<string, unknown> = { status };
    let pushResult: "sent" | "no_token" | "failed" | "skipped" = "skipped";
    let smsResult: "sent" | "no_phone" | "failed" | "skipped" = "skipped";

    if (status === "selected") {
      const title = "🎉 체험단 선정 안내";
      const bodyText =
        campaign.campaign_type === "paid"
          ? `[${campaign.title}] 체험단에 선정되셨습니다! 참가비 결제 안내를 순차적으로 드릴게요.`
          : `[${campaign.title}] 체험단에 선정되셨습니다! 곧 제품을 보내드릴게요.`;
      const linkUrl = `/trials/${campaignId}`;

      // 앱 푸시
      try {
        const { data: tokenRows } = await admin
          .from("push_tokens")
          .select("fcm_token")
          .eq("master_user_id", application.master_user_id)
          .eq("is_active", true);
        const tokens = (tokenRows ?? []).map((r) => r.fcm_token);
        if (tokens.length > 0) {
          const results = await sendPushToTokens(tokens, { title, body: bodyText, linkUrl });
          pushResult = results.some((r) => r.success) ? "sent" : "failed";
        } else {
          pushResult = "no_token";
        }
      } catch (err) {
        console.error("[PATCH .../applicants/[applicantId]] push error:", err);
        pushResult = "failed";
      }

      // 문자(SMS) — 국내 주 채널
      try {
        const solapiApiKey = process.env.SOLAPI_API_KEY;
        const solapiApiSecret = process.env.SOLAPI_API_SECRET;
        const senderNumber = process.env.SOLAPI_SENDER_NUMBER;

        if (solapiApiKey && solapiApiSecret && senderNumber) {
          const masterUser = await getMasterUser(application.master_user_id);
          if (masterUser?.phoneNumber) {
            let toPhone = masterUser.phoneNumber.replace(/\D/g, "");
            if (toPhone.startsWith("8210")) toPhone = "0" + toPhone.slice(2);
            else if (toPhone.startsWith("10")) toPhone = "0" + toPhone;

            const { SolapiMessageService } = await import("solapi");
            const messageService = new SolapiMessageService(solapiApiKey, solapiApiSecret);
            await messageService.send({
              to: toPhone,
              from: senderNumber,
              text: `[아임모델 라이브] ${bodyText}`,
            });
            smsResult = "sent";
          } else {
            smsResult = "no_phone";
          }
        }
      } catch (err) {
        console.error("[PATCH .../applicants/[applicantId]] sms error:", err);
        smsResult = "failed";
      }

      updatePayload.notified_at = new Date().toISOString();
    }

    const { data: updated, error: updateError } = await admin
      .from("trial_applications")
      .update(updatePayload)
      .eq("id", applicantId)
      .select()
      .single();
    if (updateError) throw updateError;

    return NextResponse.json({ success: true, data: updated, pushResult, smsResult });
  } catch (err) {
    console.error("[PATCH /api/admin/trials/[id]/applicants/[applicantId]]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
