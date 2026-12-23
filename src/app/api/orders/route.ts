// ============================================================
// API 라우트: 주문 생성
// POST /api/orders
// ============================================================
// 체크아웃 시 pending 상태 주문 레코드 생성
// 결제 완료 후 /api/payments/confirm에서 paid로 업데이트

import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";
import { generateOrderNumber } from "@/lib/tosspayments";
import { getMembershipStatus } from "@/lib/membership";
import { trustedMasterUserId } from "@/lib/session-user";
import { memberCoupons } from "@/lib/welcome-coupon";
import { couponDiscountOf } from "@/lib/coupon";
import { calcShippingFee, loadShipping } from "@/lib/shipping";
import { crewDiscount, referralRate } from "@/lib/crew-referral";


export async function POST(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }

    const body = await request.json();
    const {
      items,               // [{ cartItemId, productId, variantId, productName, variantInfo, unitPrice, quantity }]
      recipientName,
      recipientPhone,
      addressZipcode,
      addressMain,
      addressDetail,
      deliveryMemo,
      usedPointAmount = 0,
      usedCouponId = null,
      liveStreamId = null,
    } = body;

    if (!items?.length || !recipientName || !recipientPhone || !addressZipcode || !addressMain) {
      return NextResponse.json({ error: "필수 정보가 누락되었습니다." }, { status: 400 });
    }

    if (items.some((item: { quantity: number }) => !Number.isInteger(item.quantity) || item.quantity < 1)) {
      return NextResponse.json({ error: "수량은 1 이상의 정수여야 합니다." }, { status: 400 });
    }

    const admin = createSupabaseAdmin();
    // 요청 본문의 회원 ID는 믿지 않는다 — 남의 포인트·쿠폰·등급이 쓰이지 않게
    const masterUserId = await trustedMasterUserId(user);

    // 상품 금액은 클라이언트 값을 신뢰하지 않고 DB에서 다시 조회해 서버가 직접 계산
    const productIds: string[] = Array.from(
      new Set(items.map((item: { productId: string }) => item.productId))
    );
    const variantIds: string[] = Array.from(
      new Set(
        items
          .map((item: { variantId?: string }) => item.variantId)
          .filter((id: string | undefined): id is string => Boolean(id))
      )
    );

    const { data: products } = await admin
      .from("products")
      .select("id, base_price, sale_price, is_active, point_ratio, vendor_id, vendor_cost_type, vendor_cost_rate, vendor_supply_price")
      .in("id", productIds);
    const { data: variants } = variantIds.length
      ? await admin.from("product_variants").select("id, price_adjustment").in("id", variantIds)
      : { data: [] as { id: string; price_adjustment: number }[] };

    const productMap = new Map((products ?? []).map((p) => [p.id, p]));
    const variantMap = new Map((variants ?? []).map((v) => [v.id, v]));

    // 구매자가 크루면 크루 할인, 아니면 추천 크루 기록. 라이브 주문은 방송 크루 몫이 있어 둘 다 제외
    let isCrew = false;
    let refCrewIds = new Set<string>();
    if (!liveStreamId) {
      const { data: crews, error: crewErr } = await admin.from("live_crews").select("id, auth_user_id").is("deleted_at", null);
      if (crewErr) throw crewErr; // 화면에 보인 크루 할인 없이 결제되지 않게 멈춘다
      isCrew = crews.some((c) => c.auth_user_id === user.id);
      if (!isCrew) refCrewIds = new Set(crews.map((c) => c.id));
    }

    const verifiedItems: { productId: string; variantId?: string; productName: string; variantInfo?: Record<string, string>; unitPrice: number; quantity: number; pointRatio: number | null; refCrewId: string | null; refRate: number | null }[] = [];
    for (const item of items as { productId: string; variantId?: string; productName: string; variantInfo?: Record<string, string>; quantity: number; refCrewId?: string | null }[]) {
      const product = productMap.get(item.productId);
      if (!product || !product.is_active) {
        return NextResponse.json({ error: "판매 중이 아니거나 존재하지 않는 상품이 포함되어 있습니다." }, { status: 400 });
      }
      if (item.variantId && !variantMap.has(item.variantId)) {
        return NextResponse.json({ error: "존재하지 않는 옵션이 포함되어 있습니다." }, { status: 400 });
      }
      const priceAdjustment = item.variantId ? (variantMap.get(item.variantId)?.price_adjustment ?? 0) : 0;
      const unitPrice = (product.sale_price ?? product.base_price) + priceAdjustment;
      const refRate = item.refCrewId && refCrewIds.has(item.refCrewId) ? referralRate(product, unitPrice) : 0;
      verifiedItems.push({ ...item, unitPrice, pointRatio: product.point_ratio ?? null, refCrewId: refRate ? item.refCrewId! : null, refRate: refRate || null });
    }

    // 포인트몰 상품(point_ratio 설정됨)과 일반 상품은 장바구니 단계에서 이미 혼합이 막혀있으므로
    // 하나라도 포인트몰 상품이면 주문 전체를 포인트몰 주문으로 취급
    const isPointMallOrder = verifiedItems.length > 0 && verifiedItems.every((i) => i.pointRatio != null);

    // 금액 계산 (서버 검증된 unitPrice 기준)
    const subtotal = verifiedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const shippingFee = calcShippingFee(subtotal, await loadShipping(createSupabaseAdmin()));

    const crew = isCrew
      ? crewDiscount(verifiedItems.map((i) => ({ product: productMap.get(i.productId)!, unitPrice: i.unitPrice, quantity: i.quantity })))
      : { discount: 0, discountedSubtotal: 0 };

    // 회원 등급 할인 계산 (크루 할인 상품을 뺀 subtotal 기준 자동 적용, 아임모델 라이브 로컬 등급 기준)
    let membershipDiscount = 0;
    let membershipTierId = "normal";
    try {
      const { tier } = await getMembershipStatus(masterUserId);
      if (tier.discountRate > 0) {
        membershipTierId = tier.id;
        membershipDiscount = Math.floor((subtotal - crew.discountedSubtotal) * (tier.discountRate / 100));
      }
    } catch {
      // 등급 조회 실패 시 할인 없이 진행
    }

    // 포인트 할인 검증
    // - 일반 주문(조건 A): 10,000원 이상 구매 시, 최대 30%까지만 포인트 결제 허용, 최소 1,000P
    // - 포인트몰 주문: 최소금액 제한 없이 상품별 지정 비율(50%/100%)까지 허용
    let pointDiscount = 0;
    if (isPointMallOrder && usedPointAmount >= 1000) {
      const maxPointsAllowed = Math.floor(
        verifiedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity * ((item.pointRatio ?? 0) / 100), 0)
      );
      pointDiscount = Math.min(usedPointAmount, maxPointsAllowed);
    } else if (!isPointMallOrder && subtotal >= 10000 && usedPointAmount >= 1000) {
      const maxPointsAllowed = Math.floor(subtotal * 0.3);
      pointDiscount = Math.min(usedPointAmount, maxPointsAllowed);
    }

    // 쿠폰 할인도 클라이언트 금액을 믿지 않고, 본인이 가진 사용 가능 쿠폰인지 확인 후 서버가 계산
    let coupon = null;
    if (usedCouponId) {
      if (crew.discount > 0) {
        return NextResponse.json({ error: "크루 할인과 쿠폰은 함께 쓸 수 없습니다. 쿠폰 선택을 풀어 주세요." }, { status: 400 });
      }
      coupon = (await memberCoupons(admin, masterUserId)).find((c) => c.userCouponId === usedCouponId);
      if (!coupon) {
        return NextResponse.json({ error: "사용할 수 없는 쿠폰입니다. 쿠폰을 다시 선택해 주세요." }, { status: 400 });
      }
      if (subtotal < (coupon.minOrderAmount ?? 0)) {
        return NextResponse.json({ error: `이 쿠폰은 상품 금액 ${coupon.minOrderAmount!.toLocaleString("ko-KR")}원 이상부터 쓸 수 있습니다.` }, { status: 400 });
      }
    }
    const couponDiscount = couponDiscountOf(coupon, subtotal);

    const totalAmount = Math.max(0, subtotal + shippingFee - membershipDiscount - crew.discount - pointDiscount - couponDiscount);

    const orderNumber = generateOrderNumber();

    // 주문 레코드 생성
    const { data: order, error: orderError } = await admin
      .from("orders")
      .insert({
        order_number: orderNumber,
        master_user_id: masterUserId,
        subtotal,
        shipping_fee: shippingFee,
        membership_discount: membershipDiscount,
        membership_tier_id: membershipTierId,
        point_discount: pointDiscount,
        coupon_discount: couponDiscount,
        crew_discount: crew.discount,
        total_amount: totalAmount,
        payment_status: "pending",
        recipient_name: recipientName,
        recipient_phone: recipientPhone,
        address_zipcode: addressZipcode,
        address_main: addressMain,
        address_detail: addressDetail || null,
        delivery_memo: deliveryMemo || null,
        used_point_amount: pointDiscount,
        used_coupon_id: usedCouponId,
        used_coupon_code: coupon?.code ?? null,
        status: "pending",
        live_stream_id: liveStreamId || null,
      })
      .select("id, order_number, total_amount")
      .single();

    if (orderError || !order) {
      console.error("[POST /api/orders] 주문 생성 실패:", orderError);
      return NextResponse.json({ error: "주문 생성에 실패했습니다." }, { status: 500 });
    }

    // 주문 상품 레코드 생성 (서버 검증된 unitPrice 사용)
    const orderItems = verifiedItems.map((item) => ({
      order_id: order.id,
      product_id: item.productId,
      variant_id: item.variantId || null,
      product_name: item.productName,
      variant_info: item.variantInfo || null,
      unit_price: item.unitPrice,
      quantity: item.quantity,
      subtotal: item.unitPrice * item.quantity,
      ref_crew_id: item.refCrewId,
      ref_commission_rate: item.refRate,
    }));

    const { error: itemsError } = await admin
      .from("order_items")
      .insert(orderItems);

    if (itemsError) {
      console.error("[POST /api/orders] 주문 상품 생성 실패:", itemsError);
      // 주문 롤백
      await admin.from("orders").delete().eq("id", order.id);
      return NextResponse.json({ error: "주문 생성에 실패했습니다." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      orderId: order.id,
      orderNumber: order.order_number,
      totalAmount: order.total_amount,
      membershipDiscount,
      membershipTierId,
    });
  } catch (error) {
    console.error("[POST /api/orders]", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "서버 오류" },
      { status: 500 }
    );
  }
}
