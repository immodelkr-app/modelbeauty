// ============================================================
// POST·PATCH /api/auth/sync — 본인 닉네임·기본 배송지 저장 (아임모델 공화국에 반영)
// 대상 회원은 항상 로그인 세션으로 정한다. 요청 본문의 masterUserId는 무시.
// ============================================================

import { NextRequest, NextResponse } from "next/server";
import { updateMasterUser } from "@/lib/core-auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { trustedMasterUserId } from "@/lib/session-user";

async function save(request: NextRequest) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });

    const { name, shipping_recipient, shipping_phone, shipping_zipcode, shipping_address, shipping_detail } = await request.json();

    const masterUser = await updateMasterUser(await trustedMasterUserId(user), {
      name,
      shipping_recipient,
      shipping_phone,
      shipping_zipcode,
      shipping_address,
      shipping_detail,
    });

    // 로컬 Supabase 유저의 metadata name도 함께 업데이트하여 동기화 일치
    if (name !== undefined) {
      const { error } = await supabase.auth.updateUser({ data: { name } });
      if (error) console.warn("[/api/auth/sync] Supabase user metadata 업데이트 실패:", error);
    }

    return NextResponse.json({ success: true, ...masterUser });
  } catch (error) {
    console.error("[/api/auth/sync]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "서버 오류" }, { status: 500 });
  }
}

export { save as POST, save as PATCH };
