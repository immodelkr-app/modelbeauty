// ============================================================
// GET  /api/admin/personal-payments — 개인결제 링크 목록 (관리자 전용)
// POST /api/admin/personal-payments — 개인결제 링크 생성 { title, amount, pointRatio?, adminMemo? }
// ============================================================

import { requireStaff } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";

export async function GET() {
  const notAllowed = await requireStaff();
  if (notAllowed) return notAllowed;

  try {
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .select("*")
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
    const { title, amount, pointRatio = 0, adminMemo } = (await request.json()) as {
      title?: string;
      amount?: number;
      pointRatio?: number;
      adminMemo?: string;
    };
    const t = title?.trim() ?? "";
    const a = Number(amount);
    if (!t || t.length > 100) {
      return Response.json({ success: false, error: "결제명을 1~100자로 입력해주세요." }, { status: 400 });
    }
    // 토스 최소 결제금액 100원
    if (!Number.isInteger(a) || a < 100 || a > 100_000_000) {
      return Response.json({ success: false, error: "금액은 100원 이상 정수로 입력해주세요." }, { status: 400 });
    }

    if (!Number.isInteger(pointRatio) || pointRatio < 0 || pointRatio > 100) {
      return Response.json({ success: false, error: "포인트 사용 한도가 올바르지 않습니다." }, { status: 400 });
    }

    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .insert({ title: t, amount: a, point_ratio: pointRatio, admin_memo: adminMemo?.trim().slice(0, 500) || null })
      .select("*")
      .single();
    if (error) throw error;
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[POST /api/admin/personal-payments]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
