// 입점업체 전용 화면 인증: 로그인 계정이 관리자에 의해 연결된 업체인지 확인
// (user.id는 서버가 검증한 세션 값 — 업체 API는 반드시 이 id로만 조회한다)

import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";

export type VendorSession = { id: string; name: string; default_cost_type: string; default_cost_rate: number; default_cost_price: number | null };

export async function getVendor(): Promise<VendorSession | Response> {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ success: false, error: "로그인이 필요합니다." }, { status: 401 });

  const { data, error } = await createSupabaseAdmin()
    .from("vendors")
    .select("id, name, default_cost_type, default_cost_rate, default_cost_price")
    .eq("auth_user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();
  if (error) {
    console.error("[getVendor]", error);
    return Response.json({ success: false, error: "업체 정보를 확인할 수 없습니다." }, { status: 500 });
  }
  if (!data) return Response.json({ success: false, error: "입점업체로 등록된 계정이 아닙니다." }, { status: 403 });
  return data;
}
