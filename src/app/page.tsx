// ============================================================
// 홈 랜딩 페이지 — 아임모델 라이브 메인
// Hero + 카테고리 섹션 + 추천 상품 섹션
// ============================================================

import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { createSupabaseAdmin, createSupabaseServerClient } from "@/lib/supabase/server";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import ProductCard from "@/components/products/ProductCard";
import LiveBanner from "@/components/home/LiveBanner";
import HeroTitle from "@/components/home/HeroTitle";
import ShortsStrip from "@/components/home/ShortsStrip";
import { StarRatingDisplay } from "@/components/trials/StarRating";
import { campaignBadge, type RecruitSettings } from "@/lib/recruit-form";
import { loadLiveSlides, type LiveSlide } from "@/lib/home-live";
import { getLatestShorts, type YoutubeVideo } from "@/lib/youtube";
import { getModelBeautyInstagramPosts, type InstagramPost } from "@/lib/instagram";
import type { Category, Product, TrialReview } from "@/types";

export const metadata: Metadata = {
  title: "아임모델 라이브 | 뷰티의 시작",
  description:
    "뷰티의 시작, 아임모델 라이브. 엄선된 뷰티 제품을 합리적인 가격으로 만나보세요.",
};

// ── 카테고리 아이콘 매핑 ─────────────────────────────────

const CATEGORY_ICONS: Record<string, string> = {
  skincare: "🌸",
  makeup: "💄",
  body: "🧴",
  hair: "💆",
  sun: "☀️",
  mask: "😊",
};

const DEFAULT_ICON = "✨";

// ── 데이터 패칭 ──────────────────────────────────────────

interface HomeTrialCampaign {
  id: string;
  title: string;
  thumbnail: string | null;
  campaignType: "free" | "paid";
  price: number;
  kind: "trial" | "audition";
  settings: RecruitSettings | null;
  quota: number;
  recruitEnd: string;
}

function formatDday(recruitEnd: string): string {
  const diffDays = Math.ceil((new Date(recruitEnd).getTime() - Date.now()) / 86400000);
  if (diffDays < 0) return "마감";
  if (diffDays === 0) return "오늘 마감";
  return `D-${diffDays}`;
}

const PRODUCT_SELECT = `id, name, slug, description, base_price, sale_price,
         stock_quantity, sku, images, tags, is_active, is_featured,
         created_at, updated_at, category_id,
         categories!products_category_id_fkey ( id, name, slug )`;

function mapProductRow(p: {
  id: string; name: string; slug: string; description: string | null;
  base_price: number; sale_price: number | null; stock_quantity: number;
  sku: string | null; images: unknown; tags: string[] | null;
  is_active: boolean; is_featured: boolean; created_at: string; updated_at: string;
  category_id: string | null;
  categories: { id: string; name: string; slug: string } | { id: string; name: string; slug: string }[] | null;
}): Product {
  const cat = Array.isArray(p.categories) ? p.categories[0] : p.categories;
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    description: p.description,
    content: null,
    basePrice: p.base_price,
    salePrice: p.sale_price,
    stockQuantity: p.stock_quantity,
    sku: p.sku,
    images: (p.images as Product["images"]) ?? [],
    tags: p.tags ?? [],
    isActive: p.is_active,
    isFeatured: p.is_featured,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
    categoryId: p.category_id,
    category: cat
      ? { id: cat.id, name: cat.name, slug: cat.slug, parentId: null, sortOrder: 0, imageUrl: null, isActive: true, createdAt: "" }
      : undefined,
  } satisfies Product;
}

async function getHomeData(): Promise<{
  categories: Category[];
  featured: Product[];
  allProducts: Product[];
  shorts: YoutubeVideo[];
  instagramPosts: InstagramPost[];
  liveSlides: LiveSlide[];
  trialReviews: TrialReview[];
  trialCampaigns: HomeTrialCampaign[];
}> {
  const supabase = await createSupabaseServerClient();

  const [{ data: catData }, { data: prodData }, { data: allProdData }, liveSlides, shorts, instagramPosts, { data: trialReviewData }, { data: trialCampaignData }] = await Promise.all([
    supabase
      .from("categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order")
      .order("name")
      .limit(6),
    supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("is_active", true)
      .eq("is_featured", true)
      .order("created_at", { ascending: false })
      .limit(4),
    supabase
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(24),
    loadLiveSlides(createSupabaseAdmin()),
    getLatestShorts(6),
    getModelBeautyInstagramPosts(12),
    supabase
      .from("trial_reviews")
      .select(
        `id, campaign_id, trial_application_id, master_user_id, title, body, rating, images, external_link, created_at,
         trial_campaigns ( id, title, product_id, products ( id, name, slug ) )`
      )
      .order("created_at", { ascending: false })
      .limit(8),
    supabase
      .from("trial_campaigns")
      .select("id, title, thumbnail, campaign_type, price, kind, settings, quota, recruit_end, products ( images )")
      .eq("status", "recruiting")
      .order("recruit_end", { ascending: true })
      .limit(8),
  ]);

  const categories: Category[] = (catData ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    parentId: c.parent_id,
    sortOrder: c.sort_order,
    imageUrl: c.image_url,
    isActive: c.is_active,
    createdAt: c.created_at,
  }));

  const featured: Product[] = (prodData ?? []).map(mapProductRow);
  const allProducts: Product[] = (allProdData ?? []).map(mapProductRow);

  const trialReviews: TrialReview[] = (trialReviewData ?? []).map((r: any) => {
    const campaignRaw = Array.isArray(r.trial_campaigns) ? r.trial_campaigns[0] : r.trial_campaigns;
    const productRaw = campaignRaw
      ? (Array.isArray(campaignRaw.products) ? campaignRaw.products[0] : campaignRaw.products)
      : null;
    return {
      id: r.id,
      campaignId: r.campaign_id,
      trialApplicationId: r.trial_application_id,
      masterUserId: r.master_user_id,
      title: r.title,
      body: r.body,
      rating: r.rating,
      images: r.images ?? [],
      externalLink: r.external_link,
      isHidden: false,
      hiddenReason: null,
      createdAt: r.created_at,
      updatedAt: r.created_at,
      campaign: campaignRaw ? { id: campaignRaw.id, title: campaignRaw.title } : undefined,
      product: productRaw ? { id: productRaw.id, name: productRaw.name, slug: productRaw.slug } : undefined,
    };
  });

  const trialCampaigns: HomeTrialCampaign[] = (trialCampaignData ?? []).map((c: any) => {
    const productRaw = Array.isArray(c.products) ? c.products[0] : c.products;
    const productThumb = (productRaw?.images as { url: string }[] | undefined)?.[0]?.url ?? null;
    return {
      id: c.id,
      title: c.title,
      thumbnail: c.thumbnail ?? productThumb,
      campaignType: c.campaign_type as "free" | "paid",
      price: c.price,
      kind: c.kind,
      settings: c.settings,
      quota: c.quota,
      recruitEnd: c.recruit_end,
    };
  });

  return { categories, featured, allProducts, shorts, instagramPosts, liveSlides, trialReviews, trialCampaigns };
}

// ── 페이지 컴포넌트 ───────────────────────────────────────

export default async function HomePage() {
  const { categories, featured, allProducts, shorts, instagramPosts, liveSlides, trialReviews, trialCampaigns } = await getHomeData();

  const APP_URL = "https://www.modelbeauty.kr";

  // ── JSON-LD: Organization + WebSite ────────────────────────
  const organizationJsonLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "아임모델 라이브",
    alternateName: "IM MODEL LIVE",
    url: APP_URL,
    logo: `${APP_URL}/og-image-live.png`,
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer service",
      availableLanguage: "Korean",
    },
    sameAs: [],
  };

  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "아임모델 라이브",
    url: APP_URL,
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${APP_URL}/products?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };

  return (
    <div className="shop-layout">
      {/* JSON-LD 구조화 데이터 */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(websiteJsonLd) }}
      />

      <Header />

      <main className="shop-main">
        {/* ── 히어로 섹션 ─────────────────────────────── */}
        <section className={`hero-section${liveSlides.length ? " hero-section--banner" : ""}`} aria-label="메인 배너">
          {/* 배경 블롭 */}
          <div className="hero-blob hero-blob-1" aria-hidden="true" />
          <div className="hero-blob hero-blob-2" aria-hidden="true" />

          <h1 className="sr-only">IM MODEL LIVE 아임모델 라이브</h1>
          {liveSlides.length > 0 ? (
            <div className="hero-content hero-content--banner">
              <LiveBanner slides={liveSlides} />
            </div>
          ) : (
            <div className="hero-content">
              <div>
                <div className="hero-title-row">
                  <HeroTitle />
                </div>
                <div className="hero-actions">
                  <Link href="/live" className="hero-cta-primary">라이브 보러가기</Link>
                  <Link href="/products?featured=true" className="hero-cta-secondary">추천 아이템</Link>
                </div>
              </div>
              <Link href="/live" className="hero-image-wrap" aria-label="라이브 목록 보기">
                <Image src="/og-image-live.png" alt="" width={1200} height={630} sizes="(max-width: 768px) 100vw, 560px" className="hero-brand" priority />
              </Link>
            </div>
          )}
        </section>

        {/* ── 라이브 숏츠 (유튜브 채널 최신 숏츠 자동 노출) ─── */}
        {shorts.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 숏츠">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">Shorts</p>
                <h2 className="section-title">▶ 라이브 숏츠</h2>
              </div>
            </div>
            <ShortsStrip videos={shorts} />
          </section>
        )}

        {/* ── 인스타그램 섹션 (@im_modelbeauty 자체 게시물) ─── */}
        {instagramPosts.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 인스타그램">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">Instagram</p>
                <h2 className="section-title">📷 아임모델 라이브 인스타그램</h2>
              </div>
            </div>
            <div className="instagram-grid">
              {instagramPosts.map((post) => (
                <a
                  key={post.id}
                  href={post.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="instagram-card"
                >
                  <Image unoptimized
                    src={post.imageUrl}
                    alt={post.caption.slice(0, 60) || "아임모델 라이브 인스타그램 게시물"}
                    fill
                    sizes="(min-width: 1024px) 16.6vw, 25vw"
                    style={{ objectFit: "cover" }}
                  />
                  {post.mediaType === "VIDEO" && (
                    <span className="youtube-card-play" aria-hidden="true">▶</span>
                  )}
                </a>
              ))}
            </div>
          </section>
        )}

        {/* ── 카테고리 섹션 ─────────────────────────── */}
        <section className="category-section" aria-label="카테고리">
          <div className="section-header">
            <h2 className="section-eyebrow">Category</h2>
          </div>

          <div className="category-grid">
            {featured.length > 0 && (
              <Link href="/products?featured=true" className="category-card">
                <span className="category-card-icon" aria-hidden="true">🏆</span>
                베스트 상품
              </Link>
            )}
            {categories.length > 0 ? (
              categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/products?category=${cat.slug}`}
                  className="category-card"
                >
                  <span className="category-card-icon" aria-hidden="true">
                    {CATEGORY_ICONS[cat.slug] ?? DEFAULT_ICON}
                  </span>
                  {cat.name}
                </Link>
              ))
            ) : (
              // 데이터 없을 때 예시 카테고리
              [
                { slug: "skincare", name: "스킨케어", icon: "🌸" },
                { slug: "makeup", name: "메이크업", icon: "💄" },
                { slug: "body", name: "바디", icon: "🧴" },
                { slug: "hair", name: "헤어", icon: "💆" },
                { slug: "sun", name: "선케어", icon: "☀️" },
                { slug: "mask", name: "마스크팩", icon: "😊" },
              ].map((cat) => (
                <Link
                  key={cat.slug}
                  href={`/products?category=${cat.slug}`}
                  className="category-card"
                >
                  <span className="category-card-icon" aria-hidden="true">
                    {cat.icon}
                  </span>
                  {cat.name}
                </Link>
              ))
            )}
          </div>
        </section>

        {/* ── 체험단 모집중 섹션 (포스터 카드 + 신청 진입점) ─── */}
        {trialCampaigns.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 체험단 모집중">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">Trial Recruiting</p>
                <h2 className="section-title">🎁 체험단·오디션 모집중</h2>
              </div>
              <Link href="/trials" className="section-link">
                전체 보기 →
              </Link>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "1.25rem" }}>
              {trialCampaigns.map((c) => {
                const dday = formatDday(c.recruitEnd);
                return (
                  <Link
                    key={c.id}
                    href={`/trials/${c.id}`}
                    style={{ border: "1px solid var(--mb-gray-200)", borderRadius: "16px", overflow: "hidden", textDecoration: "none", color: "inherit", background: "#fff", display: "block" }}
                  >
                    <div style={{ position: "relative", aspectRatio: "1/1", background: "var(--mb-gray-50)" }}>
                      {c.thumbnail ? (
                        <Image src={c.thumbnail} alt={c.title} fill sizes="(max-width: 768px) 45vw, 220px" style={{ objectFit: "cover" }} />
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", fontSize: "1.75rem" }}>🎁</div>
                      )}
                      <span
                        style={{
                          position: "absolute", top: "0.6rem", left: "0.6rem",
                          fontSize: "0.68rem", fontWeight: 800, padding: "0.22rem 0.55rem", borderRadius: "999px",
                          background: c.kind !== "audition" && c.campaignType === "free" ? "var(--mb-pink-600)" : "#191919", color: "#fff",
                        }}
                      >
                        {campaignBadge(c)}
                      </span>
                      <span
                        style={{
                          position: "absolute", top: "0.6rem", right: "0.6rem",
                          fontSize: "0.68rem", fontWeight: 700, padding: "0.22rem 0.55rem", borderRadius: "999px",
                          background: "rgba(0,0,0,0.6)", color: "#fff",
                        }}
                      >
                        {dday}
                      </span>
                    </div>
                    <div style={{ padding: "0.9rem" }}>
                      <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.9375rem", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--mb-gray-900)" }}>
                        {c.title}
                      </h3>
                      <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--mb-gray-500)" }}>모집 정원 {c.quota}명</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* ── 추천 상품 섹션 ──────────────────────────── */}
        {featured.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 베스트">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">IM MODEL LIVE Best</p>
                <h2 className="section-title">아임모델 라이브 베스트</h2>
              </div>
            </div>
            <div className="product-grid">
              {featured.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}

        {/* ── 전체 상품 섹션 (모바일 2열 → 데스크탑 8열, 컴팩트 카드) ─────────── */}
        {allProducts.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 전체상품">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">All Products</p>
                <h2 className="section-title">아임모델 라이브 전체상품</h2>
              </div>
              <Link href="/products" className="section-link">
                전체 보기 →
              </Link>
            </div>
            <div className="product-grid-8col">
              {allProducts.map((product) => (
                <ProductCard key={product.id} product={product} variant="compact" />
              ))}
            </div>
          </section>
        )}

        {/* ── 추천 상품 없을 때 빈 섹션 (CTA) ─────────── */}
        {featured.length === 0 && (
          <section
            style={{
              padding: "5rem 1.5rem",
              textAlign: "center",
              background: "var(--mb-gray-50)",
            }}
            aria-label="상품 보기 유도"
          >
            <p
              style={{
                fontSize: "3rem",
                marginBottom: "1.5rem",
              }}
              aria-hidden="true"
            >
              ✨
            </p>
            <h2
              style={{
                fontSize: "1.75rem",
                fontWeight: 800,
                color: "var(--mb-gray-900)",
                letterSpacing: "-0.03em",
                marginBottom: "0.75rem",
              }}
            >
              프리미엄 뷰티를 경험해보세요
            </h2>
            <p
              style={{
                fontSize: "1rem",
                color: "var(--mb-gray-500)",
                marginBottom: "2rem",
                lineHeight: 1.7,
              }}
            >
              현역 패션 모델들이 깐깐하게 검증한 최고의 뷰티 제품들을 만나보세요.
            </p>
            <Link href="/products" className="hero-cta-primary">
              상품 둘러보기 →
            </Link>
          </section>
        )}

        {/* ── 체험 후기 섹션 (체험단이 직접 쓴 블로그형 후기) ─── */}
        {trialReviews.length > 0 && (
          <section className="products-section" aria-label="아임모델 라이브 체험 후기">
            <div className="section-header">
              <div>
                <p className="section-eyebrow">Trial Reviews</p>
                <h2 className="section-title">🎁 체험 후기</h2>
              </div>
              <Link href="/trials" className="section-link">
                체험단 보기 →
              </Link>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "1.25rem" }}>
              {trialReviews.map((r) => {
                const thumb = r.images?.[0]?.url;
                return (
                  <Link
                    key={r.id}
                    href={`/trial-reviews/${r.id}`}
                    style={{ border: "1px solid var(--mb-gray-200)", borderRadius: "16px", overflow: "hidden", textDecoration: "none", color: "inherit", background: "#fff", display: "block" }}
                  >
                    <div style={{ position: "relative", aspectRatio: "4/3", background: "var(--mb-gray-50)" }}>
                      {thumb ? (
                        <Image src={thumb} alt={r.title} fill sizes="(max-width: 768px) 45vw, 220px" style={{ objectFit: "cover" }} />
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", fontSize: "1.75rem" }}>📷</div>
                      )}
                    </div>
                    <div style={{ padding: "0.9rem" }}>
                      {r.product && (
                        <p style={{ margin: "0 0 0.3rem", fontSize: "0.7rem", color: "var(--mb-pink-600)", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {r.product.name}
                        </p>
                      )}
                      <div style={{ marginBottom: "0.3rem" }}>
                        <StarRatingDisplay rating={r.rating} size={13} />
                      </div>
                      <h3 style={{ margin: "0 0 0.35rem", fontSize: "0.9375rem", fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--mb-gray-900)" }}>
                        {r.title}
                      </h3>
                      <p style={{ margin: 0, fontSize: "0.78rem", color: "var(--mb-gray-500)", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                        {r.body}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </main>

      <Footer />
    </div>
  );
}
