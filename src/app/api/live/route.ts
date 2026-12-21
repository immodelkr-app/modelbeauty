// ============================================================
// GET  /api/live — 라이브 방송 목록 조회
// POST /api/live — 라이브 방송 신규 등록 (Admin Only)
// ============================================================

import { isStaffOrAdmin, requireAdmin, requireStaff } from "@/lib/auth-admin";
import { after } from "next/server";
import { sendBroadcastAlertsQuietly } from "@/lib/broadcast-alerts";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import type { NextRequest } from "next/server";
import { IvsClient, CreateChannelCommand } from "@aws-sdk/client-ivs";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const status = searchParams.get("status"); // upcoming | live | ended | all

    // RTMP 스트림 키/수신 엔드포인트는 관리자(방송 제어실)만 필요 — 일반 시청자에게는 노출 금지
    const isRequesterAdmin = await isStaffOrAdmin();
    // stream_key 등 비공개 컬럼은 anon/authenticated 롤에서 SELECT 권한이 REVOKE되어 있으므로
    // (응답 필드는 아래에서 관리자 여부로 걸러내더라도) select('*') 자체가 실패하지 않도록 서비스 롤 사용.
    const supabase = createSupabaseAdmin();

    let query = supabase
      .from("live_streams")
      .select(`
        *,
        live_stream_products (
          product_id,
          sort_order,
          products (
            id, name, slug, base_price, sale_price, images, is_active
          )
        ),
        live_stream_crews ( crew_id, commission_rate, live_crews ( nickname ) )
      `);

    if (status && status !== "all") {
      query = query.eq("status", status);
    }

    // 라이브 진행 중인 것을 우선, 그 다음 최신 등록순
    query = query.order("status", { ascending: false }).order("created_at", { ascending: false });

    const { data, error } = await query;
    if (error) throw error;

    // 카멜케이스 변환 및 데이터 정돈
    const streams = (data ?? []).map((stream) => {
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
            sortOrder: lp.sort_order,
          };
        })
        .filter(Boolean)
        .sort((a: any, b: any) => a.sortOrder - b.sortOrder);

      return {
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
        viewerCount: stream.viewer_count,
        createdAt: stream.created_at,
        startedAt: stream.started_at,
        endedAt: stream.ended_at,
        scheduledAt: stream.scheduled_at || null,
        notifySentAt: stream.notify_sent_at || null,
        products,
        ingestEndpoint: isRequesterAdmin ? stream.ingest_endpoint || null : null,
        streamKey: isRequesterAdmin ? stream.stream_key || null : null,
        channelArn: isRequesterAdmin ? stream.channel_arn || null : null,
        // 담당 크루·수수료율 (정산 정보라 관리자에게만)
        crew: isRequesterAdmin && stream.live_stream_crews?.[0]
          ? {
              id: stream.live_stream_crews[0].crew_id,
              nickname: stream.live_stream_crews[0].live_crews?.nickname ?? "",
              commissionRate: Number(stream.live_stream_crews[0].commission_rate),
            }
          : null,
      };
    });

    return Response.json({ success: true, data: streams });
  } catch (err: any) {
    console.error("[GET /api/live] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}

function cleanEnvValue(val: string | undefined): string | undefined {
  if (!val) return undefined;
  let cleaned = val.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  // Remove zero-width spaces, BOMs, and other control/non-printable characters
  cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF\u0000-\u001F]/g, "");
  return cleaned || undefined;
}

export async function POST(request: Request) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const {
      title,
      description,
      streamerName,
      status = "upcoming",
      coverImageUrl,
      streamUrl,
      replayUrl,
      scheduledAt,
      productIds = [],
      crewId,
      crewCommissionRate,
      orderFormUrl,
    } = body;

    if (!title || !streamerName) {
      return Response.json({ success: false, error: "제목과 스트리머 이름은 필수입니다." }, { status: 400 });
    }
    // 시청자 화면에 링크로 그대로 노출되므로 javascript: 등은 막는다
    if (orderFormUrl && !/^https:\/\//i.test(orderFormUrl)) {
      return Response.json({ success: false, error: "주문서 링크는 https:// 로 시작해야 합니다." }, { status: 400 });
    }

    let finalStreamUrl = streamUrl;
    // 크루가 지정되면 크루 고정 채널을 쓴다 — 새 채널을 만들면 크루 프리즘에 저장된 스트림키와 달라 송출이 안 보인다
    if (!finalStreamUrl && crewId) {
      const { data: crew } = await createSupabaseAdmin()
        .from("live_crews").select("ivs_playback_url").eq("id", crewId).single();
      finalStreamUrl = crew?.ivs_playback_url ?? null;
    }
    let ingestEndpoint = null;
    let streamKey = null;
    let channelArn = null;

    // AWS IVS 채널 자동 생성 로직 (스트리밍 주소가 명시적으로 들어오지 않고, AWS 키가 존재할 때)
    const awsAccessKeyId = cleanEnvValue(process.env.AWS_ACCESS_KEY_ID);
    const awsSecretAccessKey = cleanEnvValue(process.env.AWS_SECRET_ACCESS_KEY);
    const awsSessionToken = cleanEnvValue(process.env.AWS_SESSION_TOKEN);
    const awsRegion = cleanEnvValue(process.env.AWS_REGION) || "ap-northeast-2";

    const hasAwsKeys = !!(awsAccessKeyId && awsSecretAccessKey);
    if (hasAwsKeys && !finalStreamUrl) {
      try {
        console.log("[AWS IVS] Attempting channel creation. Region:", awsRegion, 
          "| KeyId prefix:", awsAccessKeyId?.slice(0, 8),
          "| HasSessionToken:", !!awsSessionToken);

        const ivs = new IvsClient({
          region: awsRegion,
          credentials: {
            accessKeyId: awsAccessKeyId!,
            secretAccessKey: awsSecretAccessKey!,
            ...(awsSessionToken ? { sessionToken: awsSessionToken } : {}),
          },
        });

        const command = new CreateChannelCommand({
          name: `modelbeauty-${Date.now()}`,
          latencyMode: "LOW", // 라이브 쇼핑에 맞는 초저지연 모드
          type: "BASIC",      // 요금 절감을 위한 원본 전송 BASIC 타입
        });

        const ivsResponse = await ivs.send(command);
        if (ivsResponse.channel && ivsResponse.streamKey) {
          finalStreamUrl = ivsResponse.channel.playbackUrl || null;
          ingestEndpoint = ivsResponse.channel.ingestEndpoint 
            ? `rtmp://${ivsResponse.channel.ingestEndpoint}/app/` 
            : null;
          streamKey = ivsResponse.streamKey.value || null;
          channelArn = ivsResponse.channel.arn || null;
          console.log("[AWS IVS] Channel created successfully. ARN:", channelArn);
        }
      } catch (awsErr: any) {
        console.error("[AWS IVS CreateChannel Error]:", awsErr.message);
        // 임시 자격 증명 만료 / 세션 토큰 누락 등의 인증 오류 → 방송 등록은 정상 완료하되 IVS 채널만 미발급으로 처리
        const isAuthError = awsErr.name === "InvalidSignatureException" 
          || awsErr.name === "UnrecognizedClientException"
          || awsErr.message?.includes("security token")
          || awsErr.message?.includes("InvalidClientTokenId")
          || awsErr.message?.includes("token");
        if (isAuthError) {
          // 인증 오류는 방송 등록 자체를 막지 않음 — IVS 없이 등록 계속 진행
          console.warn("[AWS IVS] Auth error detected. Proceeding without IVS channel. Please update AWS credentials (including AWS_SESSION_TOKEN) in Vercel environment variables.");
        } else {
          // 그 외 예외 (네트워크 오류, 권한 없음 등)도 방송 등록은 계속 진행
          console.warn("[AWS IVS] Unexpected error. Proceeding without IVS channel:", awsErr.message);
        }
      }
    }

    const admin = createSupabaseAdmin();

    // 1. 라이브 방송 생성
    const { data: stream, error: streamError } = await admin
      .from("live_streams")
      .insert({
        title,
        description: description || null,
        streamer_name: streamerName,
        status,
        cover_image_url: coverImageUrl || null,
        stream_url: finalStreamUrl || null,
        replay_url: replayUrl || null,
        order_form_url: orderFormUrl || null,
        ingest_endpoint: ingestEndpoint,
        stream_key: streamKey,
        channel_arn: channelArn,
        started_at: status === "live" ? new Date().toISOString() : null,
        scheduled_at: scheduledAt || null,
      })
      .select()
      .single();

    if (streamError) throw streamError;
    if (status === "live") after(sendBroadcastAlertsQuietly);

    // 2. 상품 매핑 정보 생성
    if (productIds.length > 0) {
      const mappings = productIds.map((productId: string, index: number) => ({
        stream_id: stream.id,
        product_id: productId,
        sort_order: index,
      }));

      const { error: mappingError } = await admin
        .from("live_stream_products")
        .insert(mappings);

      if (mappingError) {
        console.error("[POST /api/live] Mapping error:", mappingError);
      }
    }

    // 3. 크루-수수료율 매핑 저장 (live_stream_crews)
    if (crewId) {
      const commissionRate = crewCommissionRate !== undefined ? Number(crewCommissionRate) : 0;
      const { error: crewMappingError } = await admin
        .from("live_stream_crews")
        .upsert(
          { stream_id: stream.id, crew_id: crewId, commission_rate: commissionRate },
          { onConflict: "stream_id,crew_id" }
        );
      if (crewMappingError) {
        console.error("[POST /api/live] Crew mapping error:", crewMappingError);
      }
    }

    return Response.json({
      success: true,
      data: {
        id: stream.id,
        title: stream.title,
        description: stream.description,
        streamerName: stream.streamer_name,
        status: stream.status,
        coverImageUrl: stream.cover_image_url,
        streamUrl: stream.stream_url,
        replayUrl: stream.replay_url,
        ingestEndpoint: stream.ingest_endpoint,
        streamKey: stream.stream_key,
        channelArn: stream.channel_arn,
        viewerCount: stream.viewer_count,
        createdAt: stream.created_at,
        startedAt: stream.started_at,
        scheduledAt: stream.scheduled_at || null,
        ivsAutoCreated: !!channelArn, // IVS 채널 자동 발급 성공 여부
      },
    });
  } catch (err: any) {
    console.error("[POST /api/live] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const { ids } = body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return Response.json({ success: false, error: "삭제할 방송 ID 목록이 올바르지 않습니다." }, { status: 400 });
    }

    const admin = createSupabaseAdmin();
    const { error } = await admin
      .from("live_streams")
      .delete()
      .in("id", ids);

    if (error) throw error;

    return Response.json({ success: true, message: "성공적으로 삭제되었습니다." });
  } catch (err: any) {
    console.error("[DELETE /api/live] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}

