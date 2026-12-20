// GET /api/admin/live/[id]/subscribers — 방송 시작 알림 신청자 명단 (아임모델 라이브 + 모카앱)

import { requireStaff } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();
    const [app, moca] = await Promise.all([
      admin.from("live_stream_subscriptions").select("master_user_id, created_at").eq("stream_id", id),
      admin.from("live_stream_moca_subscriptions").select("nickname, created_at").eq("stream_id", id),
    ]);
    if (app.error ?? moca.error) throw app.error ?? moca.error;

    const { data: members, error } = await admin
      .schema("public")
      .from("master_users")
      .select("id, name")
      .in("id", app.data!.map((s) => s.master_user_id));
    if (error) throw error;
    const nameOf = new Map(members.map((m) => [m.id, m.name]));

    const data = [
      ...app.data!.map((s) => ({ source: "아임모델 라이브", nickname: nameOf.get(s.master_user_id) || "(닉네임 없음)", createdAt: s.created_at })),
      ...moca.data!.map((s) => ({ source: "모카", nickname: s.nickname, createdAt: s.created_at })),
    ].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/admin/live/[id]/subscribers]", err);
    return Response.json({ success: false, error: "신청자 명단을 불러오지 못했습니다." }, { status: 500 });
  }
}
