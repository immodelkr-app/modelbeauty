// ============================================================
// POST /api/live/[id]/game/pick — 시청자 가위바위보 선택 (마감·생존 여부는 DB 함수가 판정)
// ============================================================

import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";
import { trustedMasterUserId } from "@/lib/session-user";
import { isRpsPick } from "@/lib/rps";

const PICK_ERRORS: Record<string, string> = {
  too_late: "시간이 지났어요.",
  eliminated: "이번 라운드에는 참여할 수 없어요.",
  not_open: "지금은 선택할 수 없어요.",
  already: "이미 선택하셨어요.",
};

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { gameId, round, pick } = await request.json();
    if (typeof gameId !== "string" || !Number.isInteger(round) || !isRpsPick(pick)) {
      return Response.json({ success: false, error: "잘못된 요청입니다." }, { status: 400 });
    }

    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return Response.json({ success: false, error: "로그인이 필요합니다." }, { status: 401 });
    }

    const admin = createSupabaseAdmin();
    const { data: game, error: gameError } = await admin
      .from("live_rps_games")
      .select("id")
      .eq("id", gameId)
      .eq("stream_id", id)
      .maybeSingle();
    if (gameError) throw gameError;
    if (!game) return Response.json({ success: false, error: "게임을 찾을 수 없습니다." }, { status: 404 });

    const { data: result, error } = await admin.rpc("live_rps_pick", {
      p_game_id: gameId,
      p_round: round,
      p_master_user_id: await trustedMasterUserId(user),
      p_nickname: user.user_metadata?.name ?? "고객",
      p_pick: pick,
    });
    if (error) throw error;
    if (result !== "ok") {
      return Response.json({ success: false, error: PICK_ERRORS[result] ?? "선택에 실패했습니다." }, { status: 409 });
    }
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/live/[id]/game/pick] Error:", err);
    return Response.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
