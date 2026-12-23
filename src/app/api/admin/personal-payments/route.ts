// ============================================================
// GET  /api/admin/personal-payments — 개인결제 링크 목록 (관리자 전용)
// POST /api/admin/personal-payments — 개인결제 링크 생성 { title, amount, pointRatio?, adminMemo? }
// ============================================================

import { requireStaff } from "@/lib/auth-admin";
import { parsePersonalPayment } from "@/lib/personal-payments";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET() {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .select("*, crew:live_crews(nickname)")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw error;
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/admin/personal-payments]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const { pointRatio = 0, adminMemo } = body as { pointRatio?: number; adminMemo?: string };
    const { data: valid, error: invalid } = parsePersonalPayment(body);
    if (!valid) return Response.json({ success: false, error: invalid }, { status: 400 });

    if (!Number.isInteger(pointRatio) || pointRatio < 0 || pointRatio > 100) {
      return Response.json({ success: false, error: "포인트 사용 한도가 올바르지 않습니다." }, { status: 400 });
    }

    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .insert({ ...valid, point_ratio: pointRatio, admin_memo: adminMemo?.trim().slice(0, 500) || null })
      .select("*")
      .single();
    if (error) throw error;
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[POST /api/admin/personal-payments]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
