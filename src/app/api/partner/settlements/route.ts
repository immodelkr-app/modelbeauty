// ============================================================
// GET /api/partner/settlements?yearMonth=YYYY-MM — 업체 본인 정산
// - 이번 달 정산 내역: 앱 라이브(단독) + 쇼핑몰 월 정산 (관리자가 계산·저장한 금액 + 주문 상세)
// - 이번 달 입금완료(외부 방송): 방송 직후 입금한 공급가 (관리자가 금액을 적은 방송만)
// 고객 이름·연락처·주소는 내려주지 않는다
// ============================================================

import { getVendor } from "@/lib/auth-vendor";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { vendorMonthDetail } from "@/lib/vendor-settlement";

export async function GET(request: Request) {
  const vendor = await getVendor();
  if (vendor instanceof Response) return vendor;

  const yearMonth = new URL(request.url).searchParams.get("yearMonth") ?? "";
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return Response.json({ success: false, error: "연월(YYYY-MM) 형식이 필요합니다." }, { status: 400 });

  try {
    const admin = createSupabaseAdmin();
    const [settlement, detail] = await Promise.all([
      admin.from("vendor_settlement_history")
        .select("total_sales, total_payout, live_sales, live_payout, payout_status")
        .eq("vendor_id", vendor.id).eq("year_month", yearMonth).maybeSingle(),
      vendorMonthDetail(admin, vendor.id, yearMonth),
    ]);
    if (settlement.error) throw settlement.error;

    return Response.json({ success: true, data: { settlement: settlement.data, ...detail } });
  } catch (err) {
    console.error("[GET /api/partner/settlements]", err);
    return Response.json({ success: false, error: "정산 내역을 불러오지 못했습니다." }, { status: 500 });
  }
}
