import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { decryptText } from "@/lib/encryption";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { kstDate, taxReport, type Payout } from "@/lib/live-order-sheet";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

/** 방송 월 정산(crew_closings) + 앱 주문 정산(crew_settlement_history)에서 그 달에 지급한 크루 수수료. fullRrn일 때만 주민번호 전체를 준다 */
async function report(month: string | null, fullRrn: boolean) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "")) return fail("지급한 달을 선택해주세요.");

  try {
    const admin = createSupabaseAdmin();
    const [closings, app, crews] = await Promise.all([
      admin.from("crew_closings").select("crew_id, fee, tax, net, pay_date, paid_at"),
      admin.from("crew_settlement_history").select("crew_id, total_settlement, tax_amount, net_payout, updated_at").eq("payout_status", "paid"),
      admin.from("live_crews").select("id, name, nickname, resident_registration_number"),
    ]);
    const error = closings.error ?? app.error ?? crews.error;
    if (error) throw error;

    const payouts: Payout[] = [
      ...closings.data!,
      ...app.data!.map((s) => ({ crew_id: s.crew_id, fee: s.total_settlement, tax: s.tax_amount, net: s.net_payout, pay_date: kstDate(s.updated_at), paid_at: s.updated_at })),
    ];
    const crewOf = new Map(crews.data!.map((c) => [c.id, c]));
    const nameOf = (id: string) => crewOf.get(id)?.nickname || crewOf.get(id)?.name || "삭제된 크루";
    const { rows, minus, unpaid } = taxReport(payouts, month!);
    return NextResponse.json({
      success: true,
      data: {
        rows: rows.map(({ crew_id, ...r }) => {
          const digits = decryptText(crewOf.get(crew_id)?.resident_registration_number ?? "").replace(/\D/g, "");
          const rrn = digits.length === 13 ? `${digits.slice(0, 6)}-${fullRrn ? digits.slice(6) : `${digits[6]}******`}` : null;
          return { ...r, crew_id, nickname: nameOf(crew_id), name: crewOf.get(crew_id)?.name ?? "", rrn };
        }),
        minus: minus.map(nameOf),
        unpaid: unpaid.map(nameOf),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[/api/admin/crew-tax]", error);
    return fail("원천세 자료를 불러올 수 없습니다.", 500);
  }
}

/** GET /api/admin/crew-tax?month=YYYY-MM - 화면용 (주민번호 뒷자리 가림) */
export const GET = (request: NextRequest) => report(new URL(request.url).searchParams.get("month"), false);

/** POST /api/admin/crew-tax { month } - 신고용 엑셀 자료 (주민번호 전체) */
export const POST = async (request: NextRequest) => report((await request.json().catch(() => null))?.month ?? null, true);
