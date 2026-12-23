// ============================================================
// POST /api/crew/broadcasts/[id]/live — 크루가 본인 방송의 앱 라이브 시작·종료 { action: "start" | "end" }
// ============================================================

import { after } from "next/server";
import { getCrew } from "@/lib/auth-crew";
import { notifySubscribersQuietly, sendBroadcastAlertsQuietly } from "@/lib/broadcast-alerts";
import { canStartLive, isConfirmed } from "@/lib/external-activity";
import { liveHost } from "@/lib/live-form-orders";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { id } = await params;
    const action = (await request.json().catch(() => null))?.action;
    if (action !== "start" && action !== "end") return fail("잘못된 요청입니다.");
    const admin = createSupabaseAdmin();
    const { data: act, error } = await admin
      .from("crew_external_activities")
      .select("status, crew_ids, scheduled_at, ended_at, channels:crew_external_activity_channels(live_stream_id)")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!act || !(act.crew_ids ?? []).includes(crew.id)) return fail("본인 방송만 진행할 수 있습니다.", 404);
    if (liveHost(act.crew_ids) !== crew.id) return fail("공동 방송은 대표 크루만 시작·종료할 수 있습니다.", 403);
    const streamId = act.channels.find((c) => c.live_stream_id)?.live_stream_id;
    if (!isConfirmed(act.status) || !streamId) return fail("승인된 앱 라이브가 없습니다. 관리자에게 문의해주세요.");
    if (action === "start" && !canStartLive(act)) return fail("방송 시작 1시간 전부터 시작할 수 있습니다.");

    const now = new Date().toISOString();
    const { data: rows, error: uErr } = await admin
      .from("live_streams")
      .update(action === "start" ? { status: "live", started_at: now } : { status: "ended", ended_at: now, active_product_id: null })
      .eq("id", streamId)
      .eq("status", action === "start" ? "upcoming" : "live")
      .select("id");
    if (uErr) throw uErr;
    if (!rows.length) return fail("이미 처리된 방송입니다. 새로고침해주세요.", 409);
    after(sendBroadcastAlertsQuietly);
    if (action === "start") after(() => notifySubscribersQuietly(streamId));
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/crew/broadcasts/[id]/live]", err);
    return fail("처리하지 못했습니다. 다시 시도해주세요.", 500);
  }
}
