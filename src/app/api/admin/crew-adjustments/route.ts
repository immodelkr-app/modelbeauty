import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { loadCrewBroadcasts } from "@/lib/crew-broadcasts";
import { UUID_RE } from "@/lib/crew-referral";
import { toDate } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });

/** GET /api/admin/crew-adjustments - 환불·차감 기록 전체 + 기록이 있는 크루의 방송별 정산금 (월 잔액은 화면에서 crewMonth로 계산) */
export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const admin = createSupabaseAdmin();
    const [entries, crews, vendors] = await Promise.all([
      admin.from("crew_adjustments").select("*").order("entry_date", { ascending: false }).order("created_at", { ascending: false }),
      admin.from("live_crews").select("id, name, nickname, deleted_at").order("created_at"),
      admin.from("vendors").select("id, name, is_active").order("name"),
    ]);
    const error = entries.error ?? crews.error ?? vendors.error;
    if (error) throw error;

    const nameOf = (c: { name: string; nickname: string | null }) => c.nickname || c.name;
    const active = new Set((entries.data ?? []).filter((e) => e.crew_id && !e.vendor_id && !e.canceled_at).map((e) => e.crew_id));
    const balances = await Promise.all(
      (crews.data ?? []).filter((c) => active.has(c.id)).map(async (c) => {
        const { broadcasts, adjustments } = await loadCrewBroadcasts(admin, c.id);
        return { id: c.id, name: nameOf(c), adjustments, broadcasts: broadcasts.map(({ status, scheduled_at, orders }) => ({ status, scheduled_at, orders })) };
      })
    );
    return NextResponse.json({
      success: true,
      data: {
        entries: entries.data ?? [],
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

    const { error } = await createSupabaseAdmin().from("crew_adjustments").insert({ crew_id, vendor_id, entry_date, amount, reason });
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
    const { data, error } = await createSupabaseAdmin().from("crew_adjustments").update({ canceled_at: new Date().toISOString() }).eq("id", id).is("canceled_at", null).select("id");
    if (error) throw error;
    if (!data.length) return fail("이미 취소된 기록입니다. 새로고침해주세요.", 409);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/admin/crew-adjustments]", error);
    return fail("취소에 실패했습니다.", 500);
  }
}
