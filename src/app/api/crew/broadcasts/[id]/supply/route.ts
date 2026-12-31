import { getCrew } from "@/lib/auth-crew";
import { CONFIRMED_STATUSES } from "@/lib/external-activity";
import { parseSupplyPrices } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

/** PUT /api/crew/broadcasts/[id]/supply - 크루가 본인 방송의 상품별 1개 공급가 입력 { prices: [{ name, price }] }. 관리자가 공급가를 확정한 방송은 못 고친다 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { id } = await params;
    const prices = parseSupplyPrices((await request.json().catch(() => null))?.prices);
    if (!prices) return fail("상품별 공급가를 숫자로 모두 입력해주세요.");
    const { data, error } = await createSupabaseAdmin()
      .from("crew_external_activities")
      .update({ crew_supply: { prices, at: new Date().toISOString() } })
      .eq("id", id)
      .contains("crew_ids", [crew.id])
      .in("status", CONFIRMED_STATUSES)
      .lte("scheduled_at", new Date().toISOString())
      .is("vendor_payout", null)
      .select("id");
    if (error) throw error;
    if (!data.length) return fail("이미 확인이 끝났거나 입력할 수 없는 방송입니다. 새로고침해주세요.", 409);
    return Response.json({ success: true });
  } catch (err) {
    console.error("[PUT /api/crew/broadcasts/[id]/supply]", err);
    return fail("저장에 실패했습니다.", 500);
  }
}
