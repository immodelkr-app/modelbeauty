import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { vendorSalesLines } from "@/lib/vendor-settlement";

/**
 * GET /api/admin/vendor-settlements — 업체 정산 내역 조회
 */
export async function GET(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  const { searchParams } = new URL(request.url);
  const yearMonth = searchParams.get("yearMonth");

  if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
    return NextResponse.json(
      { success: false, error: "올바른 정산 연월(YYYY-MM) 형식이 필요합니다." },
      { status: 400 }
    );
  }

  try {
    const admin = createSupabaseAdmin();

    const { data: settlements, error } = await admin
      .from("vendor_settlement_history")
      .select(`
        *,
        vendor:vendors ( id, name, contact_name, contact_phone, bank_name, account_number, account_holder )
      `)
      .eq("year_month", yearMonth)
      .order("total_payout", { ascending: false });

    if (error) throw error;

    // 월별 추이 (최근 6개월)
    const { data: trendData } = await admin
      .from("vendor_settlement_history")
      .select("year_month, total_sales, total_payout")
      .order("year_month", { ascending: true });

    const trendMap: Record<string, { yearMonth: string; totalSales: number; totalPayout: number }> = {};
    (trendData ?? []).forEach((t: any) => {
      if (!trendMap[t.year_month]) {
        trendMap[t.year_month] = { yearMonth: t.year_month, totalSales: 0, totalPayout: 0 };
      }
      trendMap[t.year_month].totalSales += t.total_sales;
      trendMap[t.year_month].totalPayout += t.total_payout;
    });

    const processedSettlements = (settlements ?? []).map((s: any) => ({
      id: s.id,
      yearMonth: s.year_month,
      vendorId: s.vendor_id,
      vendorName: s.vendor?.name ?? "—",
      contactName: s.vendor?.contact_name ?? "—",
      contactPhone: s.vendor?.contact_phone ?? "—",
      bankName: s.vendor?.bank_name ?? "—",
      accountHolder: s.vendor?.account_holder ?? "—",
      accountNumber: s.vendor?.account_number ?? "—",
      totalSales: s.total_sales,
      totalPayout: s.total_payout,
      liveSales: s.live_sales,
      livePayout: s.live_payout,
      payoutStatus: s.payout_status,
      note: s.note,
      createdAt: s.created_at,
    }));

    return NextResponse.json({
      success: true,
      data: {
        settlements: processedSettlements,
        trends: Object.values(trendMap).slice(-6),
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/vendor-settlements]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}

/**
 * POST /api/admin/vendor-settlements — 업체 정산 계산 및 저장
 */
export async function POST(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const { yearMonth } = body;

    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return NextResponse.json(
        { success: false, error: "올바른 정산 연월(YYYY-MM) 형식이 필요합니다." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdmin();

    // 1. 해당 월 구매확정 주문(앱 라이브 + 쇼핑몰)의 업체 상품 줄 → 업체별 합계
    const vendorMap: Record<string, { totalSales: number; totalPayout: number; liveSales: number; livePayout: number }> = {};
    for (const line of await vendorSalesLines(admin, yearMonth)) {
      const v = (vendorMap[line.vendorId] ??= { totalSales: 0, totalPayout: 0, liveSales: 0, livePayout: 0 });
      v.totalSales += line.sales;
      v.totalPayout += line.payout;
      if (line.channel === "live") {
        v.liveSales += line.sales;
        v.livePayout += line.payout;
      }
    }

    // 2. vendor_settlement_history upsert
    // 이미 지급완료된 정산은 재계산으로 덮어쓰지 않음 (상태가 대기로 돌아가 이중 지급되는 것 방지)
    const { data: existingRows, error: existingErr } = await admin
      .from("vendor_settlement_history")
      .select("vendor_id, payout_status")
      .eq("year_month", yearMonth);
    if (existingErr) throw existingErr;
    const paidVendorIds = new Set(
      (existingRows ?? []).filter((r: any) => r.payout_status === "paid").map((r: any) => r.vendor_id)
    );
    const existingVendorIds = new Set((existingRows ?? []).map((r: any) => r.vendor_id as string));
    // 주문 취소로 이번 계산에서 빠진 업체의 기존 내역은 0으로 갱신
    const calc = { ...vendorMap };
    existingVendorIds.forEach((id) => { if (!calc[id]) calc[id] = { totalSales: 0, totalPayout: 0, liveSales: 0, livePayout: 0 }; });

    const upsertRows = Object.entries(calc)
      .filter(([vendorId, v]) => (v.totalSales > 0 || existingVendorIds.has(vendorId)) && !paidVendorIds.has(vendorId))
      .map(([vendorId, v]) => ({
        year_month: yearMonth,
        vendor_id: vendorId,
        total_sales: v.totalSales,
        total_payout: v.totalPayout,
        live_sales: v.liveSales,
        live_payout: v.livePayout,
        payout_status: "pending",
      }));

    if (upsertRows.length > 0) {
      const { error: upsertErr } = await admin
        .from("vendor_settlement_history")
        .upsert(upsertRows, { onConflict: "year_month,vendor_id" });

      if (upsertErr) throw upsertErr;
    }

    return NextResponse.json({
      success: true,
      message: `${upsertRows.length}개 업체 정산 데이터가 계산 및 저장되었습니다.`,
    });
  } catch (err) {
    console.error("[POST /api/admin/vendor-settlements]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}

/**
 * PUT /api/admin/vendor-settlements — 업체 정산 상태 변경
 */
export async function PUT(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const { ids, status } = body;

    if (!ids || !Array.isArray(ids) || ids.length === 0 || !status) {
      return NextResponse.json(
        { success: false, error: "필수 정보(ids, status)가 누락되었습니다." },
        { status: 400 }
      );
    }
    if (!["pending", "paid", "withheld"].includes(status)) {
      return NextResponse.json(
        { success: false, error: "유효하지 않은 지급 상태값입니다." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdmin();
    const { error } = await admin
      .from("vendor_settlement_history")
      .update({ payout_status: status })
      .in("id", ids);

    if (error) throw error;

    return NextResponse.json({ success: true, message: "업체 정산 상태가 업데이트되었습니다." });
  } catch (err) {
    console.error("[PUT /api/admin/vendor-settlements]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
