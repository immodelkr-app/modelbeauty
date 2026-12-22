import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { decryptText, maskAccountNumber, getApplicationKey } from "@/lib/encryption";
import type { RecruitField } from "@/lib/recruit-form";

/**
 * GET /api/admin/trials/[id]/applicants — 캠페인 신청자 목록
 * 구성형 모집이면 첨부 사진 서명 URL(1시간)과 가린 환불 계좌를 함께 내려준다.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    const { data, error } = await admin
      .from("trial_applications")
      .select("*")
      .eq("campaign_id", id)
      .order("applied_at", { ascending: true });

    if (error) throw error;

    const applicationIds = (data ?? []).map((a) => a.id);
    const { data: reviewedRows } = applicationIds.length
      ? await admin.from("trial_reviews").select("trial_application_id").in("trial_application_id", applicationIds)
      : { data: [] as { trial_application_id: string }[] };
    const reviewedSet = new Set((reviewedRows ?? []).map((r) => r.trial_application_id));

    const { data: campaign } = await admin.from("trial_campaigns").select("form_fields").eq("id", id).single();
    const imageKeys = ((campaign?.form_fields ?? []) as RecruitField[]).filter((f) => f.type === "image").map((f) => f.key);

    const imagePaths: string[] = [];
    for (const a of data ?? []) {
      for (const k of imageKeys) {
        const p = a.answers?.[k];
        if (typeof p === "string") imagePaths.push(p);
      }
    }
    const imageUrls: Record<string, string> = {};
    if (imagePaths.length) {
      const { data: signed } = await admin.storage.from("applications").createSignedUrls(imagePaths, 3600);
      for (const s of signed ?? []) if (s.path && s.signedUrl) imageUrls[s.path] = s.signedUrl;
    }

    const result = (data ?? []).map(({ refund_account_enc, ...a }) => ({
      ...a,
      has_review: reviewedSet.has(a.id),
      refund_account_masked: refund_account_enc ? maskAccountNumber(decryptText(refund_account_enc, getApplicationKey())) : null,
      image_urls: Object.fromEntries(
        imageKeys.filter((k) => typeof a.answers?.[k] === "string").map((k) => [k, imageUrls[a.answers[k]] ?? null])
      ),
    }));

    return NextResponse.json({ success: true, data: result });
  } catch (err) {
    console.error("[GET /api/admin/trials/[id]/applicants]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
