// ============================================================
// POST /api/trials/upload — 모집 신청서 사진 업로드용 서명 URL 발급 (로그인 회원)
// body: { contentType, size }
// 파일은 Vercel을 거치지 않고 브라우저에서 Supabase Storage(비공개 버킷 applications)로 바로 올린다.
// (Vercel 함수 요청 본문 4.5MB 제한 회피)
// ============================================================

import { randomUUID } from "crypto";
import { createSupabaseServerClient, createSupabaseAdmin } from "@/lib/supabase/server";

const ALLOWED_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};
const MAX_SIZE = 10 * 1024 * 1024; // 버킷 file_size_limit과 동일

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return Response.json({ success: false, error: "로그인이 필요합니다." }, { status: 401 });
    }
    const masterUserId = (user.user_metadata?.master_user_id as string | undefined) ?? user.id;

    const body = await request.json();
    const ext = ALLOWED_TYPES[String(body.contentType ?? "")];
    const size = Number(body.size);
    if (!ext) {
      return Response.json({ success: false, error: "jpg, png, webp, heic 사진만 올릴 수 있어요." }, { status: 400 });
    }
    if (!Number.isFinite(size) || size <= 0 || size > MAX_SIZE) {
      return Response.json({ success: false, error: "사진 용량은 10MB 이하만 올릴 수 있어요." }, { status: 400 });
    }

    const path = `${masterUserId}/${randomUUID()}.${ext}`;
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.storage.from("applications").createSignedUploadUrl(path);
    if (error || !data) throw error ?? new Error("signed upload url 실패");

    return Response.json({ success: true, data: { path, token: data.token } });
  } catch (err) {
    console.error("[POST /api/trials/upload] Error:", err);
    return Response.json({ success: false, error: "업로드 준비 중 오류가 발생했습니다." }, { status: 500 });
  }
}
