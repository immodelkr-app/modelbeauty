// 크루 전용 화면 인증: 로그인 계정이 관리자에 의해 연결된 크루인지 확인
// (user.id는 서버가 검증한 세션 값 — user_metadata처럼 본인이 바꿀 수 없음)

import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";

export type CrewSession = { id: string; name: string; nickname: string };

export async function getCrew(): Promise<CrewSession | Response> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ success: false, error: "로그인이 필요합니다." }, { status: 401 });

  const { data, error } = await createSupabaseAdmin()
    .from("live_crews")
    .select("id, name, nickname")
    .eq("auth_user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) {
    console.error("[getCrew]", error);
    return Response.json({ success: false, error: "크루 정보를 확인할 수 없습니다." }, { status: 500 });
  }
  if (!data) return Response.json({ success: false, error: "크루로 등록된 계정이 아닙니다. 관리자에게 계정 연결을 요청하세요." }, { status: 403 });
  return data;
}

// 크루가 고를 수 있는 구글폼 크루 이름: 본인이 나온 방송에 쓰인 이름들 + 닉네임
export async function crewLabels(admin: ReturnType<typeof createSupabaseAdmin>, crew: CrewSession) {
  const { data, error } = await admin.from("crew_external_activities").select("crew_label").contains("crew_ids", [crew.id]).order("scheduled_at", { ascending: false }).limit(500);
  if (error) throw error;
  return [...new Set([...(data ?? []).map((a) => a.crew_label), crew.nickname.trim()])].filter(Boolean);
}
