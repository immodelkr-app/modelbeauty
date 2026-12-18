import { sessionPhone } from "@/lib/session-phone";
import { createSupabaseAdmin } from "@/lib/supabase/server";

/**
 * 로그인한 본인의 마스터 회원 ID. 포인트·쿠폰·주문·개인정보는 반드시 이 값을 쓴다.
 * (요청 본문이나 user_metadata의 master_user_id는 본인이 조작할 수 있다)
 * 전화번호가 없는 계정(관리자 등)은 로그인 계정 ID를 돌려준다.
 */
export async function trustedMasterUserId(user: { id: string; phone?: string | null; email?: string | null }): Promise<string> {
  const phone = sessionPhone(user);
  if (!phone) return user.id;
  const { data, error } = await createSupabaseAdmin()
    .schema("public")
    .from("master_users")
    .select("id")
    .eq("phone_number", phone)
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? user.id;
}
