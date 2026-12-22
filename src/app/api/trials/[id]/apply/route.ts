// ============================================================
// /api/trials/[id]/apply — 모집 신청 (로그인 회원)
//
// POST  신청
//   · 기존 체험단(form_fields 없음) body: { applicantName, applicantPhone, addressZipcode, addressMain, addressDetail?,
//         youtubeChannel?, instagramId?, channelUrl?, message?, consentImageUsage }
//   · 구성형 모집(오디션 등) body: { applicantName, applicantPhone, answers, refund?: { bank, account, holder } }
// GET   내 신청서 (구성형 모집: 수정 화면 채우기 + 공개된 결과)
// PUT   내 신청서 수정 (구성형 모집, 모집 마감 전까지)
// ============================================================

import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";
import { encryptText, decryptText, getApplicationKey } from "@/lib/encryption";
import { validateAnswers, type RecruitField, type RecruitSettings } from "@/lib/recruit-form";

type Campaign = {
  id: string;
  status: string;
  recruit_start: string;
  recruit_end: string;
  form_fields: RecruitField[] | null;
  stages: string[] | null;
  settings: RecruitSettings | null;
};

async function getUserAndCampaign(campaignId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: Response.json({ success: false, error: "로그인이 필요합니다." }, { status: 401 }) };
  const masterUserId = (user.user_metadata?.master_user_id as string | undefined) ?? user.id;

  const admin = createSupabaseAdmin();
  const { data: campaign, error } = await admin
    .from("trial_campaigns")
    .select("id, status, recruit_start, recruit_end, form_fields, stages, settings")
    .eq("id", campaignId)
    .single<Campaign>();
  if (error || !campaign) {
    return { error: Response.json({ success: false, error: "모집을 찾을 수 없습니다." }, { status: 404 }) };
  }
  return { admin, masterUserId, campaign };
}

function recruitingError(campaign: Campaign): Response | null {
  const now = Date.now();
  if (
    campaign.status !== "recruiting" ||
    now < new Date(campaign.recruit_start).getTime() ||
    now > new Date(campaign.recruit_end).getTime()
  ) {
    return Response.json({ success: false, error: "지금은 모집 기간이 아닙니다." }, { status: 403 });
  }
  return null;
}

/** 구성형 신청서 본문 검증 → DB에 넣을 컬럼 */
function parseRecruitBody(campaign: Campaign, body: Record<string, unknown>, masterUserId: string) {
  const applicantName = String(body.applicantName ?? "").trim().slice(0, 50);
  const applicantPhone = String(body.applicantPhone ?? "").trim().slice(0, 30);
  if (!applicantName || !applicantPhone) return { error: "이름과 연락처는 필수입니다." };

  const { answers, error } = validateAnswers(campaign.form_fields ?? [], body.answers, `${masterUserId}/`);
  if (error) return { error };

  const row: Record<string, unknown> = { applicant_name: applicantName, applicant_phone: applicantPhone, answers };

  if ((campaign.settings?.feeAmount ?? 0) > 0) {
    const refund = (body.refund ?? {}) as Record<string, unknown>;
    const bank = String(refund.bank ?? "").trim().slice(0, 30);
    const account = String(refund.account ?? "").replace(/[^0-9-]/g, "").slice(0, 40);
    const holder = String(refund.holder ?? "").trim().slice(0, 30);
    if (!bank || account.replace(/-/g, "").length < 6 || !holder) {
      return { error: "참가비 환불 계좌(은행, 계좌번호, 예금주)를 정확히 입력해주세요." };
    }
    row.refund_bank = bank;
    row.refund_account_enc = encryptText(account, getApplicationKey());
    row.refund_holder = holder;
  }
  return { row };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: campaignId } = await params;
    const ctx = await getUserAndCampaign(campaignId);
    if (ctx.error) return ctx.error;
    const { admin, masterUserId, campaign } = ctx;

    const closed = recruitingError(campaign);
    if (closed) return closed;

    const body = await request.json();
    let insertRow: Record<string, unknown>;

    if (campaign.form_fields) {
      const parsed = parseRecruitBody(campaign, body, masterUserId);
      if (parsed.error) return Response.json({ success: false, error: parsed.error }, { status: 400 });
      insertRow = { ...parsed.row, status: campaign.stages?.[0] ?? "applied" };
    } else {
      const applicantName = String(body.applicantName ?? "").trim();
      const applicantPhone = String(body.applicantPhone ?? "").trim();
      const addressZipcode = String(body.addressZipcode ?? "").trim();
      const addressMain = String(body.addressMain ?? "").trim();
      const addressDetail = body.addressDetail ? String(body.addressDetail).trim() : null;
      const youtubeChannel = body.youtubeChannel ? String(body.youtubeChannel).trim() : null;
      const instagramId = body.instagramId ? String(body.instagramId).trim() : null;
      const channelUrl = body.channelUrl ? String(body.channelUrl).trim() : null;
      const message = body.message ? String(body.message).trim() : null;
      const consentImageUsage = body.consentImageUsage === true;

      if (!applicantName || !applicantPhone || !addressZipcode || !addressMain) {
        return Response.json({ success: false, error: "이름, 연락처, 배송지 주소는 필수입니다." }, { status: 400 });
      }
      if (!youtubeChannel && !instagramId && !channelUrl) {
        return Response.json({ success: false, error: "유튜브 채널, 인스타그램 아이디, 기타 링크 중 최소 하나는 입력해주세요." }, { status: 400 });
      }
      if (channelUrl && !/^https?:\/\//.test(channelUrl)) {
        return Response.json({ success: false, error: "기타 링크는 http(s):// 로 시작해야 합니다." }, { status: 400 });
      }
      if (!consentImageUsage) {
        return Response.json({ success: false, error: "초상권 및 콘텐츠(사진·영상) 사용 동의가 필요합니다." }, { status: 400 });
      }
      insertRow = {
        applicant_name: applicantName,
        applicant_phone: applicantPhone,
        address_zipcode: addressZipcode,
        address_main: addressMain,
        address_detail: addressDetail,
        youtube_channel: youtubeChannel,
        instagram_id: instagramId,
        channel_url: channelUrl,
        message,
        consent_image_usage: consentImageUsage,
        consent_agreed_at: new Date().toISOString(),
      };
    }

    const { data: application, error: insertError } = await admin
      .from("trial_applications")
      .insert({ ...insertRow, campaign_id: campaignId, master_user_id: masterUserId })
      .select("id")
      .single();

    if (insertError) {
      if (insertError.code === "23505") {
        return Response.json({ success: false, error: "이미 신청하셨습니다. 신청서 수정을 이용해주세요." }, { status: 409 });
      }
      throw insertError;
    }

    return Response.json({ success: true, data: application }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/trials/[id]/apply] Error:", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: campaignId } = await params;
    const ctx = await getUserAndCampaign(campaignId);
    if (ctx.error) return ctx.error;
    const { admin, masterUserId } = ctx;

    const { data: app } = await admin
      .from("trial_applications")
      .select("id, applicant_name, applicant_phone, answers, refund_bank, refund_account_enc, refund_holder, published_status, applied_at, updated_at")
      .eq("campaign_id", campaignId)
      .eq("master_user_id", masterUserId)
      .maybeSingle();

    if (!app) return Response.json({ success: true, data: null });

    // 본인 신청서의 사진 미리보기용 서명 URL
    const answers = (app.answers ?? {}) as Record<string, unknown>;
    const imagePaths = (ctx.campaign.form_fields ?? [])
      .filter((f) => f.type === "image" && typeof answers[f.key] === "string")
      .map((f) => answers[f.key] as string);
    const imageUrls: Record<string, string> = {};
    if (imagePaths.length) {
      const { data: signed } = await admin.storage.from("applications").createSignedUrls(imagePaths, 3600);
      for (const s of signed ?? []) if (s.path && s.signedUrl) imageUrls[s.path] = s.signedUrl;
    }

    return Response.json({
      success: true,
      data: {
        id: app.id,
        applicantName: app.applicant_name,
        applicantPhone: app.applicant_phone,
        answers,
        imageUrls,
        refund: app.refund_bank
          ? { bank: app.refund_bank, account: decryptText(app.refund_account_enc ?? "", getApplicationKey()), holder: app.refund_holder }
          : null,
        publishedStatus: app.published_status,
        appliedAt: app.applied_at,
        updatedAt: app.updated_at,
      },
    });
  } catch (err) {
    console.error("[GET /api/trials/[id]/apply] Error:", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: campaignId } = await params;
    const ctx = await getUserAndCampaign(campaignId);
    if (ctx.error) return ctx.error;
    const { admin, masterUserId, campaign } = ctx;

    if (!campaign.form_fields) {
      return Response.json({ success: false, error: "이 모집은 신청서 수정을 지원하지 않습니다." }, { status: 400 });
    }
    const closed = recruitingError(campaign);
    if (closed) return Response.json({ success: false, error: "모집이 마감되어 수정할 수 없습니다." }, { status: 403 });

    const parsed = parseRecruitBody(campaign, await request.json(), masterUserId);
    if (parsed.error) return Response.json({ success: false, error: parsed.error }, { status: 400 });

    const { data, error } = await admin
      .from("trial_applications")
      .update({ ...parsed.row, updated_at: new Date().toISOString() })
      .eq("campaign_id", campaignId)
      .eq("master_user_id", masterUserId)
      .select("id")
      .maybeSingle();
    if (error) throw error;
    if (!data) return Response.json({ success: false, error: "신청 내역이 없습니다." }, { status: 404 });

    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[PUT /api/trials/[id]/apply] Error:", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
