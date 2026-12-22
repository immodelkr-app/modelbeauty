// ============================================================
// 타입 정의 — 아임모델 라이브 앱
// ============================================================

// ── im-core-auth 공유 타입 ──────────────────────────────────

export type AppName = "MOCA" | "IMFF" | "MODEL_BEAUTY";

/** im-core-auth에서 sync 후 받는 마스터 유저 정보 */
export interface MasterUser {
  masterUserId: string;
  phoneNumber: string;
  name: string | null;
  integratedPoints: number;
  linkedApps: AppName[];
  shipping_recipient?: string | null;
  shipping_phone?: string | null;
  shipping_zipcode?: string | null;
  shipping_address?: string | null;
  shipping_detail?: string | null;
  grade?: string;
  grade_locked?: boolean;
  grade_locked_reason?: string | null;
}

/** im-core-auth 포인트 잔액 응답 */
export interface PointBalance {
  masterUserId: string;
  integratedPoints: number;
}

/** im-core-auth 사용 가능 쿠폰 */
export interface AvailableCoupon {
  userCouponId: string;
  code: string;
  name: string;
  discountType: "fixed" | "percent";
  discountValue: number;
  minOrderAmount: number | null;
  maxDiscountAmount: number | null;
  expiresAt: string | null;
}

// ── 상품 타입 ──────────────────────────────────────────────

export interface Category {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  imageUrl: string | null;
  isActive: boolean;
  createdAt: string;
  isPointMall?: boolean;
  pointPeriodStartsAt?: string | null;
  pointPeriodEndsAt?: string | null;
}

export interface Product {
  id: string;
  categoryId: string | null;
  name: string;
  slug: string;
  description: string | null;
  content: string | null;
  basePrice: number;
  salePrice: number | null;
  stockQuantity: number;
  sku: string | null;
  images: ProductImage[];
  tags: string[];
  isActive: boolean;
  isFeatured: boolean;
  createdAt: string;
  updatedAt: string;
  pointRatio?: number | null;
  // 조인
  category?: Category;
  options?: ProductOption[];
  variants?: ProductVariant[];
}

export interface ProductImage {
  url: string;
  alt: string;
  sortOrder: number;
}

export interface ProductOption {
  id: string;
  productId: string;
  name: string;
  values: string[];
  sortOrder: number;
}

export interface ProductVariant {
  id: string;
  productId: string;
  optionValues: Record<string, string>;
  sku: string | null;
  priceAdjustment: number;
  stockQuantity: number;
  isActive: boolean;
  createdAt: string;
}

// ── 장바구니 타입 ──────────────────────────────────────────

export interface CartItem {
  id: string;
  masterUserId: string;
  productId: string;
  variantId: string | null;
  quantity: number;
  createdAt: string;
  updatedAt: string;
  // 조인
  product?: Product;
  variant?: ProductVariant;
}

// ── 주문 타입 ──────────────────────────────────────────────

export type OrderStatus =
  | "pending"
  | "paid"
  | "preparing"
  | "shipping"
  | "delivered"
  | "confirmed"
  | "cancelled"
  | "refund_requested"
  | "refunded";

export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";

export interface Order {
  id: string;
  orderNumber: string;
  masterUserId: string;
  subtotal: number;
  shippingFee: number;
  pointDiscount: number;
  couponDiscount: number;
  totalAmount: number;
  paymentKey: string | null;
  paymentMethod: string | null;
  paymentStatus: PaymentStatus;
  paidAt: string | null;
  recipientName: string;
  recipientPhone: string;
  addressZipcode: string;
  addressMain: string;
  addressDetail: string | null;
  deliveryMemo: string | null;
  usedPointAmount: number;
  usedCouponId: string | null;
  usedCouponCode: string | null;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  // 조인
  items?: OrderItem[];
  shippingInfo?: ShippingInfo;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  variantId: string | null;
  productName: string;
  variantInfo: Record<string, string> | null;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  createdAt: string;
}

// ── 배송 타입 ──────────────────────────────────────────────

export interface ShippingInfo {
  id: string;
  orderId: string;
  carrierCode: string;
  carrierName: string;
  trackingNumber: string;
  trackingUrl: string | null;
  shippedAt: string;
  deliveredAt: string | null;
  lastTrackedAt: string | null;
  trackingStatus: TrackingStatus | null;
  createdAt: string;
}

export interface TrackingStatus {
  level: number;
  state: {
    id: string;
    text: string;
  };
  time: string;
  location: {
    name: string;
  };
  message: string;
}

// ── 환불 타입 ──────────────────────────────────────────────

export type RefundStatus = "pending" | "approved" | "rejected" | "completed";

export interface RefundRequest {
  id: string;
  orderId: string;
  masterUserId: string;
  reason: string;
  detailReason: string | null;
  refundAmount: number;
  pointRefundAmount: number;
  couponRefund: boolean;
  status: RefundStatus;
  adminNote: string | null;
  processedAt: string | null;
  processedBy: string | null;
  createdAt: string;
}

// ── API 응답 공통 타입 ────────────────────────────────────

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// ── 라이브커머스 타입 ────────────────────────────────────

export interface LiveStream {
  id: string;
  title: string;
  description: string | null;
  streamerName: string;
  status: "upcoming" | "live" | "ended";
  coverImageUrl: string | null;
  streamUrl: string | null;
  replayUrl: string | null;
  activeProductId: string | null;
  viewerCount: number;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  // 조인용
  products?: Product[];
  activeProduct?: Product;
}

export interface LiveStreamProduct {
  id: string;
  streamId: string;
  productId: string;
  sortOrder: number;
}

export interface LiveStreamChat {
  id: string;
  streamId: string;
  masterUserId: string;
  nickname: string;
  message: string;
  createdAt: string;
}

export interface ProductVideo {
  id: string;
  productId: string;
  streamId: string | null;
  title: string;
  videoUrl: string;
  thumbnailUrl: string | null;
  sourceType: "live_replay" | "manual";
  durationSec: number | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  masterUserId: string;
  orderId: string;
  rating: number;
  body: string;
  images: { url: string }[];
  isHidden: boolean;
  hiddenReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductReviewSummary {
  average: number;
  count: number;
}

export interface TrialReview {
  id: string;
  campaignId: string;
  trialApplicationId: string;
  masterUserId: string;
  title: string;
  body: string;
  rating: number;
  images: { url: string }[];
  externalLink: string | null;
  isHidden: boolean;
  hiddenReason: string | null;
  createdAt: string;
  updatedAt: string;
  campaign?: { id: string; title: string };
  product?: { id: string; name: string; slug: string };
}

export interface TrialReviewSummary {
  average: number;
  count: number;
}

export interface TrialCampaign {
  id: string;
  productId: string | null;
  vendorId: string | null;
  title: string;
  description: string | null;
  content: string | null;
  thumbnail: string | null;
  campaignType: "free" | "paid";
  price: number;
  /** 모집 유형 (없으면 체험단) */
  kind?: "trial" | "audition";
  /** 구성형 신청서 (없으면 기존 체험단 고정 양식) */
  formFields?: import("@/lib/recruit-form").RecruitField[] | null;
  settings?: import("@/lib/recruit-form").RecruitSettings | null;
  resultsPublishedAt?: string | null;
  quota: number;
  recruitStart: string;
  recruitEnd: string;
  status: "draft" | "recruiting" | "selecting" | "closed";
  createdAt: string;
  updatedAt: string;
  product: {
    id: string;
    name: string;
    slug: string;
    images: { url: string }[];
    basePrice: number;
    salePrice: number | null;
  } | null;
  applicantCount: number;
}

export interface TrialApplication {
  id: string;
  campaignId: string;
  masterUserId: string;
  channelUrl: string;
  message: string | null;
  status: "applied" | "selected" | "rejected";
  appliedAt: string;
}

