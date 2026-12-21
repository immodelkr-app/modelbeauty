// ============================================================
// POST /api/live/[id]/auction/bid — 경매 입찰 { auctionId, amount }
// 회원 ID는 로그인 세션에서만 가져온다. 금액·마감·연장 판정은 DB 함수(live_auction_bid)가 서버 시간으로 한다.
// ============================================================

import { notifyNewWinners } from "@/lib/live-auction-server";
import { trustedMasterUserId } from "@/lib/session-user";
import { createSupabaseAdmin, createSupabaseServerClient } from "@/lib/supabase/server";

const BID_ERRORS: Record<string, string> = {
  not_open: "진행 중인 경매가 아니에요.",
  too_late: "마감됐어요.",
  already_top: "이미 최고가에 참여 중이에요. 다른 분이 더 높게 부르면 다시 입찰할 수 있어요.",
  top_full: "최고가 자리가 다 찼어요. 더 높은 금액으로 입찰해주세요.",
  too_low: "다른 분이 먼저 입찰했어요. 금액을 다시 확인해주세요.",
  over_max: "상한가보다 높게 입찰할 수 없어요.",
};

const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { auctionId, amount } = await request.json();
    if (typeof auctionId !== "string" || !Number.isInteger(amount) || amount <= 0) return fail("잘못된 요청입니다.", 400);

    const { data: { user } } = await (await createSupabaseServerClient()).auth.getUser();
    if (!user) return fail("로그인이 필요합니다.", 401);

    const admin = createSupabaseAdmin();
    const { data: auction, error: findError } = await admin
      .from("live_auctions")
      .select("id")
      .eq("id", auctionId)
      .eq("stream_id", id)
      .maybeSingle();
    if (findError) throw findError;
    if (!auction) return fail("경매를 찾을 수 없습니다.", 404);

    const { data: result, error } = await admin.rpc("live_auction_bid", {
      p_auction_id: auctionId,
      p_master_user_id: await trustedMasterUserId(user),
      p_nickname: user.user_metadata?.name ?? "고객",
      p_amount: amount,
    });
    if (error) throw error;
    if (result === "max") {
      await notifyNewWinners(admin, auctionId, id);
      return Response.json({ success: true, closed: true });
    }
    if (result !== "ok") return fail(BID_ERRORS[result] ?? "입찰에 실패했습니다.", 409);
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/live/[id]/auction/bid]", err);
    return fail("서버 오류", 500);
  }
}
