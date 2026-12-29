// ============================================================
// GET   /api/admin/settings — 관리자 설정 조회 (Admin Only)
// PATCH /api/admin/settings — 관리자 설정 저장 (Admin Only)
// ============================================================

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { parseShipping } from "@/lib/shipping";
import { CREW_RATES_KEY, parseRates } from "@/lib/live-order-sheet";
import { LOCATION_NAMES_KEY, parseLocationNames } from "@/lib/external-activity";

export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const admin = createSupabaseAdmin();
    const { data, error } = await admin.from("system_settings").select("key, value");
    if (error) throw error;

    const settings: Record<string, unknown> = {};
    for (const row of data ?? []) {
      settings[row.key] = row.value;
    }

    return Response.json({ success: true, data: settings });
  } catch (err: any) {
    console.error("[GET /api/admin/settings] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const { key } = body;
    const value = key === "shipping" ? parseShipping(body.value) : key === LOCATION_NAMES_KEY ? parseLocationNames(body.value) : key === CREW_RATES_KEY ? parseRates(body.value) : body.value;

    if (!key || typeof key !== "string") {
      return Response.json({ success: false, error: "key가 필요합니다." }, { status: 400 });
    }
    if (key === CREW_RATES_KEY && !value) return Response.json({ success: false, error: "크루 수수료율 설정 값을 확인해주세요." }, { status: 400 });

    const admin = createSupabaseAdmin();
    // value 컬럼은 NOT NULL — null 저장은 "설정 해제"로 보고 행을 지운다
    const { error } = value == null
      ? await admin.from("system_settings").delete().eq("key", key)
      : await admin.from("system_settings").upsert({ key, value, updated_at: new Date().toISOString() });

    if (error) throw error;

    return Response.json({ success: true });
  } catch (err: any) {
    console.error("[PATCH /api/admin/settings] Error:", err);
    return Response.json({ success: false, error: err.message ?? "서버 오류" }, { status: 500 });
  }
}
