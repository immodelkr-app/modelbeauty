// POST /api/live/[id]/moca-subscribe  body: { ticket } — 모카앱 회원의 방송 시작 알림 조회/신청/취소
// 모카 서버(api/live-alert.js)가 로그인 회원을 확인하고 서명한 요청만 받는다.

import { createSupabaseAdmin } from "@/lib/supabase/server";
import { verifyMocaTicket } from "@/lib/moca-ticket";

type Payload = { kind: string; streamId: string; uid: string; nickname: string; action: "status" | "on" | "off" };

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const p = verifyMocaTicket<Payload>((await request.json().catch(() => ({})))?.ticket);
  if (!p || p.kind !== "live-subscribe" || p.streamId !== id || !p.uid || !p.nickname) {
    return Response.json({ success: false, error: "잘못된 요청입니다." }, { status: 401 });
  }

  try {
    const table = createSupabaseAdmin().from("live_stream_moca_subscriptions");
    if (p.action === "on") {
      const { error } = await table.upsert({ stream_id: id, moca_user_id: p.uid, nickname: p.nickname });
      if (error) throw error;
      return Response.json({ success: true, subscribed: true });
    }
    if (p.action === "off") {
      const { error } = await table.delete().eq("stream_id", id).eq("moca_user_id", p.uid);
      if (error) throw error;
      return Response.json({ success: true, subscribed: false });
    }
    const { data, error } = await table.select("stream_id").eq("stream_id", id).eq("moca_user_id", p.uid).maybeSingle();
    if (error) throw error;
    return Response.json({ success: true, subscribed: !!data });
  } catch (err) {
    console.error("[POST /api/live/[id]/moca-subscribe]", err);
    return Response.json({ success: false, error: "알림 신청을 처리하지 못했습니다." }, { status: 500 });
  }
}
