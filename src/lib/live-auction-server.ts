// 경매 낙찰자에게 결제 링크가 생긴 직후: 연락처(관리자 문자 버튼용)를 채우고 앱푸시로 알린다.
// DB 함수가 링크를 처음 만든 호출에서만 부른다 (마감 확정이 true였을 때, 상한가 낙찰, 차순위 넘기기).

import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { getMasterUser } from "@/lib/core-auth";
import { sendPushToTokens } from "@/lib/fcm";

export async function notifyNewWinners(admin: ReturnType<typeof createSupabaseAdmin>, auctionId: string, streamId: string) {
  try {
    const { data: rows, error } = await admin
      .from("personal_payments")
      .select("id, bidder_id, amount, title")
      .eq("live_auction_id", auctionId)
      .eq("status", "pending")
      .is("winner_phone", null);
    if (error) throw error;

    await Promise.all(
      (rows ?? []).map(async (row) => {
        const phone = await getMasterUser(row.bidder_id)
          .then((u) => (u.phoneNumber ?? "").replace(/\D/g, ""))
          .catch((err) => {
            console.error("[live-auction] 낙찰자 연락처 조회 실패:", row.id, err);
            return "";
          });
        if (phone) await admin.from("personal_payments").update({ winner_phone: phone }).eq("id", row.id);

        const { data: tokens } = await admin
          .from("push_tokens")
          .select("fcm_token")
          .eq("master_user_id", row.bidder_id)
          .eq("is_active", true);
        if (tokens?.length) {
          await sendPushToTokens(
            tokens.map((t) => t.fcm_token),
            {
              title: "🔨 경매 낙찰을 축하드려요!",
              body: `${row.title} · ${row.amount.toLocaleString()}원 — 30분 안에 결제해주세요.`,
              linkUrl: `https://www.modelbeauty.kr/live/${streamId}`, // 앱은 신뢰 호스트 전체 URL만 연다
            }
          ).catch((err) => console.error("[live-auction] 낙찰 푸시 실패:", row.id, err));
        }
      })
    );
  } catch (err) {
    console.error("[live-auction] 낙찰 알림 처리 실패:", auctionId, err);
  }
}
