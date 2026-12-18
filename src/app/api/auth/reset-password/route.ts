// ============================================================
// API 라우트: 비밀번호 재설정
// POST /api/auth/reset-password
// ============================================================
// [1단계] nickname + realName + phone → 본인확인 (앱 구분 없이 마스터 유저 레벨 검증)
//         → MOCA·IMFF에만 가입된 유저도 통과 가능
// [2단계] 같은 본인확인 정보 + newPassword → 다시 확인한 뒤 비밀번호 변경
//         (요청에 담긴 masterUserId·uid는 믿지 않는다 — 채팅·리뷰에 공개되는 값이다)
//         → 아임모델 라이브 Supabase Auth 계정 없으면 im-core-auth sync 후 자동 생성

import { NextRequest, NextResponse } from "next/server";
import { getMasterUserByNickname, getMasterUser, syncMasterUser, getMasterUserByPhone } from "@/lib/core-auth";
import { sessionPhone } from "@/lib/session-phone";
import { createSupabaseAdmin } from "@/lib/supabase/server";

/** 닉네임·실명·휴대폰 본인확인. 일치하지 않으면 null */
async function verifyIdentity(nickname: string, realName: string, phoneDigits: string) {
  // 닉네임 조회 실패 시 휴대폰 번호로 fallback 조회 (실명을 닉네임란에 입력했거나 닉네임 미설정 유저 대비)
  const ref = (await getMasterUserByNickname(nickname)) ?? (await getMasterUserByPhone(phoneDigits));
  if (!ref) return null;

  const detail = await getMasterUser(ref.masterUserId);
  const masterPhone = (detail.phoneNumber || "").replace(/\D/g, "");
  if (!masterPhone || masterPhone !== phoneDigits) return null;

  // 실명은 im-core-auth에 등록돼 있을 때만 검증
  const extra = detail as { realName?: string | null; real_name?: string | null };
  const masterRealName = extra.realName ?? extra.real_name ?? null;
  if (masterRealName && masterRealName.trim() !== realName) return null;

  return {
    masterUserId: ref.masterUserId,
    phoneNumber: masterPhone,
    // 로그인 시 사용할 닉네임은 아임모델 공화국에 등록된 실제 닉네임을 우선한다.
    // (입력값을 그대로 쓰면 닉네임 칸에 잘못 적은 실명이 로그인 닉네임으로 저장되는 버그가 있었음)
    nickname: detail.name || nickname,
    realName: masterRealName || realName,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { nickname, realName, phoneNumber, newPassword } = body as Record<string, unknown>;

    if (typeof nickname !== "string" || typeof realName !== "string" || typeof phoneNumber !== "string" ||
        !nickname.trim() || !realName.trim() || !phoneNumber.trim()) {
      return NextResponse.json(
        { found: false, error: "nickname, realName, phoneNumber는 모두 필수입니다." },
        { status: 400 }
      );
    }

    const verified = await verifyIdentity(nickname.trim(), realName.trim(), phoneNumber.replace(/\D/g, ""));
    if (!verified) {
      return NextResponse.json({ found: false, error: "일치하는 회원 정보를 찾을 수 없습니다." }, { status: 200 });
    }

    // ── 2단계: 비밀번호 변경 ──────────────────────────────────
    if (newPassword !== undefined) {
      if (typeof newPassword !== "string" || newPassword.length < 6) {
        return NextResponse.json({ error: "비밀번호는 6자리 이상이어야 합니다." }, { status: 400 });
      }

      const adminClient = createSupabaseAdmin();
      const authEmail = `${verified.phoneNumber}@modelbeauty.kr`;

      // 전화번호가 같은 기존 계정 탐색
      const { data: { users: allUsers }, error: listError } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
      if (listError) throw listError;
      const existingUser = allUsers.find((u) => sessionPhone(u) === verified.phoneNumber);

      if (existingUser) {
        // 비밀번호 업데이트 + email 비어있으면 자동 생성/보정
        const { error: updateError } = await adminClient.auth.admin.updateUserById(existingUser.id, {
          password: newPassword,
          ...(existingUser.email ? {} : { email: authEmail, email_confirm: true }),
        });
        if (updateError) {
          console.error("[POST /api/auth/reset-password] 비밀번호 변경 실패:", updateError);
          return NextResponse.json({ error: "비밀번호 변경에 실패했습니다." }, { status: 500 });
        }
        return NextResponse.json({ success: true }, { status: 200 });
      }

      // ── 아임모델 라이브 Supabase Auth 계정이 없는 경우 (MOCA·IMFF 전용 유저) ──
      // im-core-auth에 MODEL_BEAUTY 연동 생성 후 Supabase Auth 계정 신규 생성
      const { data: newUserData, error: createError } = await adminClient.auth.admin.createUser({
        email: authEmail,
        password: newPassword,
        email_confirm: true,
        user_metadata: {
          master_user_id: verified.masterUserId,
          name: verified.nickname,
          real_name: verified.realName,
          phone: verified.phoneNumber,
        },
      });

      if (createError || !newUserData?.user) {
        console.error("[POST /api/auth/reset-password] Supabase 계정 생성 실패:", createError);
        return NextResponse.json(
          { error: "계정 생성에 실패했습니다." },
          { status: 500 }
        );
      }

      const newLocalUserId = newUserData.user.id;

      // im-core-auth에 MODEL_BEAUTY 앱 연동 생성 (비중단)
      try {
        await syncMasterUser({
          phoneNumber: verified.phoneNumber,
          appName: "MODEL_BEAUTY",
          localUserId: newLocalUserId,
          // im-core-auth /api/auth/sync는 name 필드를 "닉네임"으로 저장한다(realName은 저장 안 함).
          // 여기 실명을 넣으면 마스터유저(모카/IMFF와 공유)의 닉네임이 실명으로 덮어써진다.
          name: verified.nickname,
          realName: verified.realName,
          nickname: verified.nickname,
        });
      } catch (syncErr) {
        console.warn("[reset-password] im-core-auth sync 실패 (비중단):", syncErr);
      }

      return NextResponse.json({ success: true }, { status: 200 });
    }

    // ── 1단계: 본인확인 결과 ──────────────────────────────────
    return NextResponse.json(
      { found: true, phoneNumber: verified.phoneNumber, nickname: verified.nickname, realName: verified.realName },
      { status: 200 }
    );
  } catch (error) {
    console.error("[POST /api/auth/reset-password]", error);
    const message = error instanceof Error ? error.message : "서버 오류";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
