// 입점업체가 보내는 상품 입력값 검증 → products 컬럼. 업체가 정할 수 있는 칸만 받는다
// (vendor_id·공급 조건·노출 여부·카테고리·slug는 서버/관리자 몫)

import { sanitizeProductContent } from "@/lib/sanitize-product-content";

export const PARTNER_PRODUCT_COLUMNS = "id, name, description, content, base_price, sale_price, stock_quantity, images, is_active, approval_status, reject_reason, created_at";

const UPLOAD_PREFIX = `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/$/, "")}/storage/v1/object/public/product-images/`;
const isUploadUrl = (u: unknown): u is string => typeof u === "string" && u.startsWith(UPLOAD_PREFIX);
const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const toInt = (v: unknown) => (v === "" || v == null ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);

/** 성공 시 컬럼 객체, 실패 시 오류 문구 */
export function partnerProductFields(body: any) {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 100) return "상품명을 100자 이내로 입력해주세요.";
  const basePrice = toInt(body.basePrice);
  const salePrice = toInt(body.salePrice);
  const stock = toInt(body.stockQuantity) ?? 0;
  if (basePrice == null || Number.isNaN(basePrice) || Number.isNaN(salePrice) || Number.isNaN(stock)) return "가격·재고는 0 이상의 숫자로 입력해주세요.";
  if (salePrice != null && salePrice > basePrice) return "판매가는 정가보다 클 수 없습니다.";

  // 이미지는 우리 저장소에 올린 URL만 (외부 이미지·임의 HTML 차단)
  const images: string[] = Array.isArray(body.images) ? body.images.filter(isUploadUrl).slice(0, 10) : [];
  const detailImages: string[] = Array.isArray(body.detailImages) ? body.detailImages.filter(isUploadUrl).slice(0, 30) : [];
  if (images.length === 0) return "대표 이미지를 1장 이상 올려주세요.";

  return {
    name,
    description: typeof body.description === "string" ? body.description.trim().slice(0, 2000) || null : null,
    base_price: basePrice,
    sale_price: salePrice,
    stock_quantity: stock,
    images: images.map((url, i) => ({ url, alt: name, sortOrder: i })),
    // 관리자 상품 폼의 "이미지 상세" 형식과 같게 저장 (관리자가 그대로 열어 고칠 수 있음)
    content: sanitizeProductContent(detailImages.map((u) => `<img src="${escapeAttr(u)}" alt="${escapeAttr(name)}" style="width:100%;display:block;" />`).join("\n") || null),
  };
}

