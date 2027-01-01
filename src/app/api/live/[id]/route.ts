// ============================================================
// GET   /api/live/[id] — 단일 라이브 방송 상세 조회
// PATCH /api/live/[id] — 라이브 방송 정보 수정 (Admin Only)
// ============================================================

import { linkYoutubeLive } from "@/lib/youtube-live";
import { isStaffOrAdmin, requireStaff } from "@/lib/auth-admin";
import { after } from "next/server";
import { notifySubscribersQuietly, sendBroadcastAlertsQuietly } from "@/lib/broadcast-alerts";
import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";

export const maxDuration = 60; // 응답 후 신청자 푸시 발송 시간

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const supabase = await createSupabaseServerClient();
    // RTMP 스트림 키/수신 엔드포인트는 관리자(방송 제어실)만 필요 — 일반 시청자 폴링에는 노출 금지
    const isRequesterAdmin = await isStaffOrAdmin();
    // stream_key 등 비공개 컬럼은 anon/authenticated 롤에서 SELECT 권한이 REVOKE되어 있으므로
    // (응답 필드는 아래에서 관리자 여부로 걸러내더라도) select('*') 자체가 실패하지 않도록 서비스 롤 사용.
    const admin = createSupabaseAdmin();

    const { data: stream, error } = await admin
      .from("live_streams")
      .select(`
        *,
        live_stream_products (
          product_id,
          sort_order,
          is_live_deal,
          deal_ends_at,
          products (
            id, name, slug, base_price, sale_price, images, is_active, stock_quantity
          )
        )
      `)
      .eq("id", id)
      .single();

    if (error || !stream) {
      return Response.json({ success: false, error: "방송을 찾을 수 없습니다." }, { status: 404 });
    }

    // 이 방송으로 귀속된 결제완료 주문의 상품별 판매수량 집계 ("실시간 판매량" 뱃지용)
    const { data: soldRows } = await supabase
      .from("order_items")
      .select("product_id, quantity, orders!inner(live_stream_id, payment_status)")
      .eq("orders.live_stream_id", id)
      .eq("orders.payment_status", "paid");

    const soldCountByProduct = new Map<string, number>();
    for (const row of soldRows ?? []) {
      const prev = soldCountByProduct.get(row.product_id) ?? 0;
      soldCountByProduct.set(row.product_id, prev + row.quantity);
    }

    // 매핑 상품 추출 및 정렬
    const rawProducts = stream.live_stream_products ?? [];
    const products = rawProducts
      .map((lp: any) => {
        const prod = lp.products;
        if (!prod) return null;
        return {
          id: prod.id,
          name: prod.name,
          slug: prod.slug,
          basePrice: prod.base_price,
          salePrice: prod.sale_price,
          images: prod.images ?? [],
          isActive: prod.is_active,
          stockQuantity: prod.stock_quantity,
          sortOrder: lp.sort_order,
          isLiveDeal: lp.is_live_deal ?? false,
          dealEndsAt: lp.deal_ends_at ?? null,
          soldCount: soldCountByProduct.get(prod.id) ?? 0,
        };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => a.sortOrder - b.sortOrder);

    // 알림 구독자 수 (관리자 제어실 참고용)
    const [appSubs, mocaSubs] = await Promise.all([
      admin.from("live_stream_subscriptions").select("id", { count: "exact", head: true }).eq("stream_id", id),
      admin.from("live_stream_moca_subscriptions").select("stream_id", { count: "exact", head: true }).eq("stream_id", id),
    ]);

    const streamData = {
      id: stream.id,
      title: stream.title,
      description: stream.description,
      streamerName: stream.streamer_name,
      status: stream.status,
      coverImageUrl: stream.cover_image_url,
      streamUrl: stream.stream_url,
      replayUrl: stream.replay_url,
      orderFormUrl: stream.order_form_url ?? null,
      activeProductId: stream.active_product_id,
      pinnedMessage: stream.pinned_message ?? null,
      viewerCount: stream.viewer_count,
      subscriberCount: (appSubs.count ?? 0) + (mocaSubs.count ?? 0),
      createdAt: stream.created_at,
      startedAt: stream.started_at,
      endedAt: stream.ended_at,
      scheduledAt: stream.scheduled_at || null,
      products,
      ingestEndpoint: isRequesterAdmin ? stream.ingest_endpoint || null : null,
      streamKey: isRequesterAdmin ? stream.stream_key || null : null,
      channelArn: isRequesterAdmin ? stream.channel_arn || null : null,
    };

    return Response.json({ success: true, data: streamData });
  } catch (err: any) {
    console.error("[GET /api/live/[id]] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const body = await request.json();
    const {
      title,
      description,
      streamerName,
      status,
      coverImageUrl,
      streamUrl,
      replayUrl,
      scheduledAt,
      productIds, // 변경할 상품 매핑 배열
      orderFormUrl,
    } = body;

    // 시청자 화면에 링크로 그대로 노출되므로 javascript: 등은 막는다
    if (orderFormUrl && !/^https:\/\//i.test(orderFormUrl)) {
      return Response.json({ success: false, error: "주문서 링크는 https:// 로 시작해야 합니다." }, { status: 400 });
    }

    const admin = createSupabaseAdmin();

    const updatePayload: Record<string, unknown> = {};
    if (title !== undefined) updatePayload.title = title;
    if (description !== undefined) updatePayload.description = description;
    if (streamerName !== undefined) updatePayload.streamer_name = streamerName;
    if (status !== undefined) {
      updatePayload.status = status;
      // 상태가 실제로 바뀔 때만 기록 — 제목만 고쳐도 시작·종료 시각이 덮어써지지 않게
      const { data: current, error: currentError } = await admin.from("live_streams").select("status").eq("id", id).single();
      if (currentError) throw currentError;
      if (status === current.status) {
        // 변화 없음
      } else if (status === "live") {
        const problem = streamUrl ? null : await linkYoutubeLive(admin, id);
        if (problem) return Response.json({ success: false, error: problem }, { status: 409 });
        updatePayload.started_at = new Date().toISOString();
      } else if (status === "ended") {
        updatePayload.ended_at = new Date().toISOString();
      }
    }
    if (coverImageUrl !== undefined) updatePayload.cover_image_url = coverImageUrl;
    // 방송 중에는 빈칸으로 덮지 않는다 (유튜브 주소는 시작할 때 자동으로 채워진다)
    if (streamUrl || (streamUrl !== undefined && status !== "live")) updatePayload.stream_url = streamUrl;
    if (replayUrl !== undefined) updatePayload.replay_url = replayUrl;
    if (orderFormUrl !== undefined) updatePayload.order_form_url = orderFormUrl || null;
    if (scheduledAt !== undefined) updatePayload.scheduled_at = scheduledAt || null;

    // 1. 라이브 방송 정보 업데이트
    if (Object.keys(updatePayload).length > 0) {
      const { error: updateError } = await admin
        .from("live_streams")
        .update(updatePayload)
        .eq("id", id);

      if (updateError) throw updateError;
    }
    if (updatePayload.started_at || updatePayload.ended_at) after(sendBroadcastAlertsQuietly);
    if (updatePayload.started_at) after(() => notifySubscribersQuietly(id));

    // 2. 상품 매핑 정보 업데이트
    if (productIds !== undefined) {
      // 라이브특가(is_live_deal/deal_ends_at)는 상품 매핑과 별개로 관리되는 값이라
      // 삭제 후 재생성 시 사라지지 않도록, 기존 값을 미리 조회해서 남아있는 상품에는 그대로 유지한다.
      const { data: existingMappings } = await admin
        .from("live_stream_products")
        .select("product_id, is_live_deal, deal_ends_at")
        .eq("stream_id", id);

      const dealFlagsByProduct = new Map(
        (existingMappings ?? []).map((m) => [m.product_id, { isLiveDeal: m.is_live_deal, dealEndsAt: m.deal_ends_at }])
      );

      // 기존 매핑 삭제
      const { error: deleteError } = await admin
        .from("live_stream_products")
        .delete()
        .eq("stream_id", id);

      if (deleteError) throw deleteError;

      // 새 매핑 추가 (기존에 매핑돼 있던 상품의 라이브특가 플래그는 유지, 새로 추가된 상품은 기본값)
      if (productIds.length > 0) {
        const mappings = productIds.map((productId: string, index: number) => {
          const existing = dealFlagsByProduct.get(productId);
          return {
            stream_id: id,
            product_id: productId,
            sort_order: index,
            is_live_deal: existing?.isLiveDeal ?? false,
            deal_ends_at: existing?.dealEndsAt ?? null,
          };
        });

        const { error: insertError } = await admin
          .from("live_stream_products")
          .insert(mappings);

        if (insertError) throw insertError;
      }
    }

    return Response.json({ success: true, message: "수정 완료" });
  } catch (err: any) {
    console.error("[PATCH /api/live/[id]] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
