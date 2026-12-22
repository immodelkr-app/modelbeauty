// ============================================================
// GET /trials/[id] — 체험단 상세 페이지 (Server Component)
// ============================================================

import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";
import TrialApplyPanel from "@/components/trials/TrialApplyPanel";
import RecruitApplyPanel from "@/components/trials/RecruitApplyPanel";
import { campaignBadge, type RecruitField, type RecruitSettings } from "@/lib/recruit-form";
import TrialReviews from "@/components/trials/TrialReviews";
import ShareButtons from "@/components/products/ShareButtons";
import type { TrialCampaign, TrialReview } from "@/types";

const APP_URL = "https://www.modelbeauty.kr";

async function getCampaign(id: string): Promise<{
  campaign: TrialCampaign;
  alreadyApplied: boolean;
  myPublishedStatus: string | null;
  canWriteReview: boolean;
  reviews: TrialReview[];
} | null> {
  const supabase = await createSupabaseServerClient();

  const { data: campaign, error } = await supabase
    .from("trial_campaigns")
    .select(
      `id, product_id, vendor_id, title, description, content, thumbnail, campaign_type, price,
       kind, form_fields, settings, results_published_at, quota, recruit_start, recruit_end, status, created_at, updated_at,
       products ( id, name, slug, images, base_price, sale_price )`
    )
    .eq("id", id)
    .single();

  if (error || !campaign) return null;

  // trial_applications는 RLS가 서비스 롤 전용(공개 정책 없음)이라 admin 클라이언트로 조회한다.
  const admin = createSupabaseAdmin();

  const { count } = await admin
    .from("trial_applications")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", id);

  const { data: reviewRows } = await supabase
    .from("trial_reviews")
    .select("id, campaign_id, trial_application_id, master_user_id, title, body, rating, images, external_link, created_at")
    .eq("campaign_id", id)
    .order("created_at", { ascending: false });

  const reviews: TrialReview[] = (reviewRows ?? []).map((r) => ({
    id: r.id,
    campaignId: r.campaign_id,
    trialApplicationId: r.trial_application_id,
    masterUserId: r.master_user_id,
    title: r.title,
    body: r.body,
    rating: r.rating,
    images: (r.images as { url: string }[]) ?? [],
    externalLink: r.external_link,
    isHidden: false,
    hiddenReason: null,
    createdAt: r.created_at,
    updatedAt: r.created_at,
  }));

  const { data: { user } } = await supabase.auth.getUser();
  let alreadyApplied = false;
  let myPublishedStatus: string | null = null;
  let canWriteReview = false;
  if (user) {
    const masterUserId = (user.user_metadata?.master_user_id as string | undefined) ?? user.id;
    const { data: mine } = await admin
      .from("trial_applications")
      .select("id, status, published_status")
      .eq("campaign_id", id)
      .eq("master_user_id", masterUserId)
      .maybeSingle();
    alreadyApplied = !!mine;
    myPublishedStatus = mine?.published_status ?? null;
    if (mine?.status === "selected") {
      // 공개 목록(reviews)은 RLS로 is_hidden 후기가 걸러지므로, 숨김 처리된 후기까지
      // 포함해 이미 작성했는지 판단하려면 관리자 클라이언트로 별도 확인해야 한다.
      const { data: existingReview } = await admin
        .from("trial_reviews")
        .select("id")
        .eq("trial_application_id", mine.id)
        .maybeSingle();
      canWriteReview = !existingReview;
    }
  }

  const productRaw = Array.isArray(campaign.products) ? campaign.products[0] : campaign.products;

  return {
    canWriteReview,
    myPublishedStatus,
    reviews,
    campaign: {
      id: campaign.id,
      productId: campaign.product_id,
      vendorId: campaign.vendor_id,
      title: campaign.title,
      description: campaign.description,
      content: campaign.content,
      thumbnail: campaign.thumbnail,
      campaignType: campaign.campaign_type as "free" | "paid",
      price: campaign.price,
      kind: campaign.kind as "trial" | "audition",
      formFields: campaign.form_fields as RecruitField[] | null,
      settings: campaign.settings as RecruitSettings | null,
      resultsPublishedAt: campaign.results_published_at,
      quota: campaign.quota,
      recruitStart: campaign.recruit_start,
      recruitEnd: campaign.recruit_end,
      status: campaign.status as TrialCampaign["status"],
      createdAt: campaign.created_at,
      updatedAt: campaign.updated_at,
      product: productRaw
        ? {
            id: productRaw.id,
            name: productRaw.name,
            slug: productRaw.slug,
            images: (productRaw.images as { url: string }[]) ?? [],
            basePrice: productRaw.base_price,
            salePrice: productRaw.sale_price,
          }
        : null,
      applicantCount: count ?? 0,
    },
    alreadyApplied,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const result = await getCampaign(id);
  if (!result) return { title: "모집을 찾을 수 없습니다" };
  if (result.campaign.kind === "audition") {
    return { title: `${result.campaign.title} | 아임모델 라이브 오디션`, description: result.campaign.description ?? undefined };
  }
  return {
    title: `${result.campaign.title} | 아임모델 라이브 체험단`,
    description: result.campaign.description ?? (result.campaign.product ? `${result.campaign.product.name} 체험단 모집` : `${result.campaign.title} 체험단 모집`),
  };
}

function formatDday(recruitEnd: string): string {
  const diffDays = Math.ceil((new Date(recruitEnd).getTime() - Date.now()) / 86400000);
  if (diffDays < 0) return "마감";
  if (diffDays === 0) return "오늘 마감";
  return `D-${diffDays}`;
}

export default async function TrialDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getCampaign(id);
  if (!result) notFound();

  const { campaign, alreadyApplied, myPublishedStatus, canWriteReview, reviews } = result;
  const isAudition = campaign.kind === "audition";
  const kindLabel = isAudition ? "오디션" : "체험단";
  const settings = campaign.settings ?? {};
  const fee = settings.feeAmount ?? 0;
  const showResults = !!campaign.formFields && !!campaign.resultsPublishedAt;
  const myResultMessage = myPublishedStatus ? settings.stageMessages?.[myPublishedStatus] : undefined;
  const thumbnail = campaign.thumbnail ?? campaign.product?.images?.[0]?.url ?? null;
  const dday = formatDday(campaign.recruitEnd);
  const isClosed = campaign.status !== "recruiting" || dday === "마감";

  return (
    <div className="shop-container" style={{ paddingTop: "2rem", paddingBottom: "4rem", maxWidth: 720 }}>
      <nav style={{ fontSize: "0.8125rem", color: "var(--mb-gray-500)", marginBottom: "1.25rem" }}>
        <Link href={isAudition ? "/trials?kind=audition" : "/trials"} style={{ color: "inherit" }}>{kindLabel}</Link>
        <span style={{ margin: "0 0.4rem" }}>/</span>
        <span style={{ color: "var(--mb-gray-900)" }}>{campaign.title}</span>
      </nav>

      <div style={{ position: "relative", width: "100%", aspectRatio: "1/1", borderRadius: "20px", overflow: "hidden", background: "var(--mb-gray-50)" }}>
        {thumbnail ? (
          <Image src={thumbnail} alt={campaign.product?.name ?? campaign.title} fill sizes="(max-width: 768px) 100vw, 720px" style={{ objectFit: "cover" }} priority />
        ) : (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", fontSize: "3rem" }}>✨</div>
        )}
      </div>

      <div style={{ display: "flex", gap: "0.5rem", margin: "1rem 0 0.75rem" }}>
        <span
          style={{
            fontSize: "0.75rem", fontWeight: 800, padding: "0.3rem 0.7rem", borderRadius: "999px",
            background: !isAudition && campaign.campaignType === "free" ? "var(--mb-pink-50)" : "#191919",
            color: !isAudition && campaign.campaignType === "free" ? "var(--mb-pink-600)" : "#fff",
          }}
        >
          {campaignBadge(campaign)}
        </span>
        <span style={{ fontSize: "0.75rem", fontWeight: 700, padding: "0.3rem 0.7rem", borderRadius: "999px", background: "var(--mb-gray-100)", color: "var(--mb-gray-600)" }}>
          {dday}
        </span>
      </div>

      <h1 style={{ fontSize: "1.5rem", fontWeight: 800, margin: "0.5rem 0 0.75rem", color: "var(--mb-gray-900)" }}>
        {campaign.title}
      </h1>

      {campaign.product && (
        <Link
          href={`/products/${campaign.product.slug}`}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
            fontSize: "0.875rem",
            fontWeight: 700,
            color: "#db2777",
            background: "rgba(219,39,119,0.08)",
            border: "1px solid rgba(219,39,119,0.3)",
            borderRadius: "14px",
            padding: "0.85rem 1.1rem",
            margin: "0 0 1.25rem",
            textDecoration: "none",
          }}
        >
          <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
            <span style={{ fontSize: "1.1rem" }}>🛍️</span>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {campaign.product.name} 상품 보러가기
            </span>
          </span>
          <span style={{ flexShrink: 0 }}>→</span>
        </Link>
      )}

      {campaign.description && (
        <p style={{ fontSize: "0.9375rem", color: "var(--mb-gray-700, #374151)", lineHeight: 1.7, margin: "0 0 1.25rem" }}>
          {campaign.description}
        </p>
      )}

      <ShareButtons
        productName={campaign.title}
        productUrl={`${APP_URL}/trials/${campaign.id}`}
        thumbnailUrl={thumbnail ?? undefined}
        description={campaign.description}
        buttonLabel={isAudition ? "오디션 지원하기" : "체험단 신청하기"}
      />

      <div
        style={{
          display: "flex",
          gap: "1.5rem",
          padding: "1rem 1.25rem",
          background: "var(--mb-gray-50)",
          borderRadius: "14px",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <p style={{ margin: "0 0 0.25rem", fontSize: "0.75rem", color: "var(--mb-gray-500)" }}>모집 기간</p>
          <p style={{ margin: 0, fontSize: "0.875rem", fontWeight: 700 }}>
            {new Date(campaign.recruitStart).toLocaleDateString("ko-KR")} ~ {new Date(campaign.recruitEnd).toLocaleDateString("ko-KR")}
          </p>
        </div>
        <div>
          <p style={{ margin: "0 0 0.25rem", fontSize: "0.75rem", color: "var(--mb-gray-500)" }}>정원 / 신청</p>
          <p style={{ margin: 0, fontSize: "0.875rem", fontWeight: 700 }}>{campaign.quota}명 / {campaign.applicantCount}명</p>
        </div>
        {fee > 0 && (
          <div>
            <p style={{ margin: "0 0 0.25rem", fontSize: "0.75rem", color: "var(--mb-gray-500)" }}>참가비</p>
            <p style={{ margin: 0, fontSize: "0.875rem", fontWeight: 700 }}>{fee.toLocaleString()}원</p>
          </div>
        )}
      </div>

      {showResults && settings.announcementTitle && (
        <section
          aria-label="결과 발표"
          style={{ border: "2px solid var(--mb-pink-600)", borderRadius: "16px", padding: "1.25rem", marginBottom: "1.5rem", background: "var(--mb-pink-50)" }}
        >
          <p style={{ margin: "0 0 0.35rem", fontSize: "0.75rem", fontWeight: 800, color: "var(--mb-pink-600)" }}>📢 결과 발표</p>
          <h2 style={{ margin: "0 0 0.5rem", fontSize: "1.1rem", fontWeight: 800 }}>{settings.announcementTitle}</h2>
          {settings.announcementBody && (
            <p style={{ margin: 0, fontSize: "0.875rem", lineHeight: 1.7, whiteSpace: "pre-wrap", color: "var(--mb-gray-700, #374151)" }}>
              {settings.announcementBody}
            </p>
          )}
          {alreadyApplied && myPublishedStatus && (
            <div style={{ marginTop: "1rem", padding: "1rem", borderRadius: "12px", background: "#fff" }}>
              <p style={{ margin: "0 0 0.35rem", fontSize: "0.75rem", color: "var(--mb-gray-500)" }}>내 결과</p>
              <p style={{ margin: "0 0 0.35rem", fontSize: "1.25rem", fontWeight: 800 }}>{myPublishedStatus}</p>
              {myResultMessage && <p style={{ margin: 0, fontSize: "0.875rem", lineHeight: 1.6 }}>{myResultMessage}</p>}
            </div>
          )}
          {!alreadyApplied && (
            <p style={{ margin: "0.75rem 0 0", fontSize: "0.8125rem", color: "var(--mb-gray-500)" }}>
              지원하셨다면 지원할 때 쓴 계정으로 로그인하면 내 결과가 보여요.
            </p>
          )}
        </section>
      )}

      <div style={{ marginBottom: "2rem" }}>
        {campaign.formFields ? (
          <RecruitApplyPanel
            campaignId={campaign.id}
            kindLabel={kindLabel}
            isClosed={isClosed}
            initialApplied={alreadyApplied}
            fields={campaign.formFields}
            feeAmount={fee}
            feeAccount={settings.feeAccount ?? ""}
            videoEmail={settings.videoEmail ?? ""}
            campaignTitle={campaign.title}
          />
        ) : (
          <TrialApplyPanel campaignId={campaign.id} isClosed={isClosed} initialApplied={alreadyApplied} />
        )}
      </div>

      {campaign.content && (
        <div
          className="product-detail-html"
          style={{ borderTop: "1px solid var(--mb-gray-200)", paddingTop: "1.5rem" }}
          dangerouslySetInnerHTML={{ __html: campaign.content }}
        />
      )}

      {!isAudition && <TrialReviews campaignId={campaign.id} initialReviews={reviews} canWrite={canWriteReview} />}
    </div>
  );
}
