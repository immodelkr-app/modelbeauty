// ============================================================
// GET   /api/live/[id]/game — 현재/최근 가위바위보 게임 상태 (진행자 제한시간 초과 시 자동 선택 처리)
// POST  /api/live/[id]/game — 게임 열기 (Staff Only)
// PATCH /api/live/[id]/game — 라운드 시작 / 진행자 선택 / 당첨 발표 / 취소 (Staff Only)
// ============================================================

import { requireStaff } from "@/lib/auth-admin";
import { issueCoupon } from "@/lib/core-auth";
import { isRpsPick, type RpsGame } from "@/lib/rps";
import { trustedMasterUserId } from "@/lib/session-user";
import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";

type Params = { params: Promise<{ id: string }> };

const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });

async function latestGame(streamId: string) {
  const { data, error } = await createSupabaseAdmin()
    .from("live_rps_games")
    .select("*")
    .eq("stream_id", streamId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function GET(_request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();

    let game = await latestGame(id);
    if (!game) return Response.json({ success: true, data: null });

    // 별도 타이머 없이, 화면들이 폴링할 때 시간 초과를 확인해 서버가 대신 고른다
    if (game.status === "active" && game.round_status === "picking" && Date.now() > Date.parse(game.host_closes_at)) {
      const { error } = await admin.rpc("live_rps_reveal", { p_game_id: game.id, p_host_pick: null });
      if (error) throw error;
      game = await latestGame(id);
      if (!game) return Response.json({ success: true, data: null });
    }

    const supabase = await createSupabaseServerClient();
    const [countResult, survivorResult, authResult] = await Promise.all([
      admin
        .from("live_rps_entries")
        .select("round", { count: "exact", head: true })
        .eq("game_id", game.id)
        .eq("round", game.round),
      admin
        .from("live_rps_entries")
        .select("nickname, coupon_issue_status")
        .eq("game_id", game.id)
        .eq("round", game.eligible_round)
        .eq("result", "win")
        .order("picked_at"),
      supabase.auth.getUser(),
    ]);
    if (countResult.error) throw countResult.error;
    if (survivorResult.error) throw survivorResult.error;

    const user = authResult.data.user;
    let mine: { round: number; pick: RpsGame["myPick"]; result: RpsGame["myResult"] }[] = [];
    if (user) {
      const { data, error } = await admin
        .from("live_rps_entries")
        .select("round, pick, result")
        .eq("game_id", game.id)
        .eq("master_user_id", await trustedMasterUserId(user))
        .in("round", [game.round, game.eligible_round]);
      if (error) throw error;
      mine = data;
    }
    const myRound = mine.find((e) => e.round === game.round);
    const isSurvivor = mine.some((e) => e.round === game.eligible_round && e.result === "win");
    const msLeft = (at: string | null) => (at ? Math.max(0, Date.parse(at) - Date.now()) : 0);

    const data: RpsGame = {
      id: game.id,
      status: game.status,
      prizeLabel: game.prize_label,
      winnerTarget: game.winner_target,
      round: game.round,
      roundStatus: game.round_status,
      pickMsLeft: msLeft(game.pick_closes_at),
      hostMsLeft: msLeft(game.host_closes_at),
      hostPick: game.host_pick,
      hostAuto: game.host_auto,
      pickCount: countResult.count ?? 0,
      survivorCount: game.survivor_count,
      lastRoundParticipants: game.last_round_participants,
      lastRoundSurvivors: game.last_round_survivors,
      survivors: survivorResult.data.map((s) => ({ nickname: s.nickname, couponIssueStatus: s.coupon_issue_status })),
      eligible: game.eligible_round === 0 || isSurvivor,
      isSurvivor,
      myPick: myRound?.pick ?? null,
      myResult: myRound?.result ?? null,
    };
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/live/[id]/game] Error:", err);
    return fail("서버 오류", 500);
  }
}

export async function POST(request: Request, { params }: Params) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { prizeLabel, couponTemplateId, winnerTarget } = await request.json();
    if (typeof prizeLabel !== "string" || !prizeLabel.trim() || !Number.isInteger(winnerTarget) || winnerTarget < 1) {
      return fail("입력값을 확인해 주세요.", 400);
    }

    const { error } = await createSupabaseAdmin().from("live_rps_games").insert({
      stream_id: id,
      prize_label: prizeLabel.trim(),
      coupon_template_id: couponTemplateId || null,
      winner_target: winnerTarget,
    });
    if (error?.code === "23505") return fail("이미 진행 중인 게임이 있습니다.", 409);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/live/[id]/game] Error:", err);
    return fail("서버 오류", 500);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const { gameId, action, pick } = await request.json();
    const admin = createSupabaseAdmin();

    const { data: game, error: gameError } = await admin
      .from("live_rps_games")
      .select("id")
      .eq("id", gameId)
      .eq("stream_id", id)
      .maybeSingle();
    if (gameError) throw gameError;
    if (!game) return fail("게임을 찾을 수 없습니다.", 404);

    if (action === "start") {
      const { data: started, error } = await admin.rpc("live_rps_start_round", { p_game_id: gameId });
      if (error) throw error;
      return started ? Response.json({ success: true }) : fail("지금은 라운드를 시작할 수 없습니다.", 409);
    }

    if (action === "reveal") {
      if (!isRpsPick(pick)) return fail("가위·바위·보 중 하나를 골라 주세요.", 400);
      const { data: result, error } = await admin.rpc("live_rps_reveal", { p_game_id: gameId, p_host_pick: pick });
      if (error) throw error;
      if (result === "not_closed") return fail("아직 고객이 고르는 중입니다.", 409);
      if (result === "not_open") return fail("이미 결과가 공개되었습니다.", 409);
      return Response.json({ success: true });
    }

    if (action === "cancel") {
      const { error } = await admin
        .from("live_rps_games")
        .update({ status: "cancelled", ended_at: new Date().toISOString() })
        .eq("id", gameId)
        .eq("status", "active");
      if (error) throw error;
      return Response.json({ success: true });
    }

    if (action === "finish") {
      // 조건부 업데이트로 한 번만 통과 → 쿠폰 중복 발급 방지
      const { data: ended, error } = await admin
        .from("live_rps_games")
        .update({ status: "ended", ended_at: new Date().toISOString() })
        .eq("id", gameId)
        .eq("status", "active")
        .eq("round_status", "revealed")
        .gt("eligible_round", 0)
        .select("eligible_round, coupon_template_id")
        .maybeSingle();
      if (error) throw error;
      if (!ended) return fail("먼저 생존자가 나와야 발표할 수 있습니다.", 409);

      const couponTemplateId = ended.coupon_template_id;
      if (couponTemplateId) {
        const { data: winners, error: winnerError } = await admin
          .from("live_rps_entries")
          .update({ coupon_issue_status: "pending" })
          .eq("game_id", gameId)
          .eq("round", ended.eligible_round)
          .eq("result", "win")
          .select("master_user_id");
        if (winnerError) throw winnerError;

        await Promise.all(
          winners.map(async ({ master_user_id }) => {
            let status = "issued";
            try {
              await issueCoupon({ masterUserId: master_user_id, couponTemplateId, issuedBy: "model_beauty_live_game" });
            } catch (couponError) {
              console.error("[PATCH /api/live/[id]/game] 쿠폰 자동 발급 실패:", couponError);
              status = "failed";
            }
            const { error: statusError } = await admin
              .from("live_rps_entries")
              .update({ coupon_issue_status: status })
              .eq("game_id", gameId)
              .eq("round", ended.eligible_round)
              .eq("master_user_id", master_user_id);
            if (statusError) console.error("[PATCH /api/live/[id]/game] 발급 상태 저장 실패:", statusError);
          })
        );
      }
      return Response.json({ success: true });
    }

    return fail("잘못된 요청입니다.", 400);
  } catch (err) {
    console.error("[PATCH /api/live/[id]/game] Error:", err);
    return fail("서버 오류", 500);
  }
}
