// GET /api/admin/vendor-settlements/detail?yearMonth=YYYY-MM&vendorId=... — 업체 정산 표 펼침
// 업체 화면(/partner) 정산 탭과 같은 계산: 구매확정 주문 상세 + 외부 방송 입금 내역

import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { vendorMonthDetail } from "@/lib/vendor-settlement";

export async function GET(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  const params = new URL(request.url).searchParams;
  const yearMonth = params.get("yearMonth") ?? "";
  const vendorId = params.get("vendorId") ?? "";
  if (!/^\d{4}-\d{2}$/.test(yearMonth) || !vendorId) {
    return Response.json({ success: false, error: "yearMonth(YYYY-MM)와 vendorId가 필요합니다." }, { status: 400 });
  }

  try {
    return Response.json({ success: true, data: await vendorMonthDetail(createSupabaseAdmin(), vendorId, yearMonth) });
  } catch (err) {
    console.error("[GET /api/admin/vendor-settlements/detail]", err);
    return Response.json({ success: false, error: "상세를 불러오지 못했습니다." }, { status: 500 });
  }
}
