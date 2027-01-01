import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { loadCrewBroadcasts } from "@/lib/crew-broadcasts";
import { SHIP_ENTRY } from "@/lib/crew-month";
import { UUID_RE } from "@/lib/crew-referral";
import { toDate } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { depositUses } from "@/lib/vendor-deposit";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

// 마감한 달의 금액은 고정이므로 그 달 날짜로 기록을 넣거나 빼면 어디에도 반영되지 않는다 → 막는다
async function closedMonth(admin: ReturnType<typeof createSupabaseAdmin>, crewId: string, date: string) {
  const { data, error } = await admin.from("crew_closings").select("year_month").eq("crew_id", crewId).gte("year_month", date.slice(0, 7)).limit(1);
  if (error) throw error;
  return data.length > 0;
}

/** GET /api/admin/crew-adjustments - 환불·차감 기록 전체 + 크루별 방송 정산금·월 마감 (월 잔액은 화면에서 crewMonth로 계산) */
export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const admin = createSupabaseAdmin();
    const [entries, crews, vendors, uses] = await Promise.all([
      admin.from("crew_adjustments").select("*").order("entry_date", { ascending: false }).order("created_at", { ascending: false }),
      admin.from("live_crews").select("id, name, nickname, deleted_at").order("created_at"),
      admin.from("vendors").select("id, name, is_active").order("name"),
      depositUses(admin),
    ]);
    const error = entries.error ?? crews.error ?? vendors.error;
    if (error) throw error;

    const nameOf = (c: { name: string; nickname: string | null }) => c.nickname || c.name;
    const balances = await Promise.all(
      (crews.data ?? []).map(async (c) => {
        const { broadcasts, adjustments, closings } = await loadCrewBroadcasts(admin, c.id);
        return { id: c.id, name: nameOf(c), deleted: !!c.deleted_at, adjustments, closings, broadcasts: broadcasts.map(({ id, crew_label, status, scheduled_at, orders, vendor }) => ({ id, crew_label, status, scheduled_at, orders, vendor: vendor?.name ?? null })) };
      })
    );
    // 무료배송 택배비는 저장된 기록이 아니라 주문서에서 계산한 값 (마감한 것은 정산서에 있다)
    const ships = balances.flatMap((b) => [...b.closings.flatMap((c) => c.entries), ...b.adjustments].filter((e) => e.id.startsWith(SHIP_ENTRY)).map((e) => ({ ...e, crew_id: b.id, vendor_id: null, canceled_at: null })));
    return NextResponse.json({
      success: true,
      data: {
        entries: [...(entries.data ?? []), ...uses, ...ships].sort((a, b) => b.entry_date.localeCompare(a.entry_date)), // 방송에서 쓴 예치금, 무료배송 택배비도 함께 보여준다
        crews: balances,
        crewOptions: (crews.data ?? []).map((c) => ({ id: c.id, name: nameOf(c), active: !c.deleted_at })),
        vendorOptions: (vendors.data ?? []).map((v) => ({ id: v.id, name: v.name, active: v.is_active })),
      },
    });
  } catch (error) {
    console.error("[GET /api/admin/crew-adjustments]", error);
    return fail("환불·차감 기록을 불러올 수 없습니다.", 500);
  }
}

/** POST /api/admin/crew-adjustments - 기록 추가 { crew_id, vendor_id(있으면 업체 디파짓, crew_id는 관련 크루 표시), entry_date, amount(부호 포함), reason } */
export async function POST(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const crew_id = body?.crew_id || null;
    const vendor_id = body?.vendor_id || null;
    const reason = String(body?.reason ?? "").trim();
    const entry_date = toDate(body?.entry_date);
    const amount = body?.amount;
    if ((!crew_id && !vendor_id) || [crew_id, vendor_id].some((id) => id && !UUID_RE.test(id))) return fail("크루 또는 업체를 선택해주세요.");
    if (!entry_date) return fail("날짜를 입력해주세요.");
    if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000_000) return fail("금액을 확인해주세요.");
    if (!reason || reason.length > 300) return fail("사유를 입력해주세요. (300자 이내)");

    const admin = createSupabaseAdmin();
    if (crew_id && !vendor_id && (await closedMonth(admin, crew_id, entry_date))) return fail("이미 정산을 마감한 달입니다. 마감하지 않은 달의 날짜로 적어주세요.", 409);
    const { error } = await admin.from("crew_adjustments").insert({ crew_id, vendor_id, entry_date, amount, reason });
    if (error) throw error;
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[POST /api/admin/crew-adjustments]", error);
    return fail("저장에 실패했습니다.", 500);
  }
}

/** PATCH /api/admin/crew-adjustments - 잘못 넣은 기록 취소 { id }. 기록은 남고 계산에서만 빠진다 */
export async function PATCH(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await request.json();
    if (!UUID_RE.test(id ?? "")) return fail("기록을 선택해주세요.");
    const admin = createSupabaseAdmin();
    const { data: row, error: rErr } = await admin.from("crew_adjustments").select("crew_id, vendor_id, entry_date").eq("id", id).maybeSingle();
    if (rErr) throw rErr;
    if (row?.crew_id && !row.vendor_id && (await closedMonth(admin, row.crew_id, row.entry_date))) return fail("이미 마감한 정산에 들어간 기록이라 취소할 수 없습니다. 이번 달 날짜로 반대 금액을 추가해주세요.", 409);
    const { data, error } = await admin.from("crew_adjustments").update({ canceled_at: new Date().toISOString() }).eq("id", id).is("canceled_at", null).select("id");
    if (error) throw error;
    if (!data.length) return fail("이미 취소된 기록입니다. 새로고침해주세요.", 409);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/admin/crew-adjustments]", error);
    return fail("취소에 실패했습니다.", 500);
  }
}
