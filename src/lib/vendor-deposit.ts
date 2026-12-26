import type { createSupabaseAdmin } from "@/lib/supabase/server";
import { kstDate } from "@/lib/live-order-sheet";

type Admin = ReturnType<typeof createSupabaseAdmin>;

/** 방송 공급가에서 쓴 예치금 (환불·차감 기록과 같은 모양, 음수). 취소·반려된 방송은 쓰지 않은 것으로 본다 */
export async function depositUses(admin: Admin) {
  const { data, error } = await admin
    .from("crew_external_activities")
    .select("id, title, crew_ids, vendor_id, scheduled_at, deposit_used")
    .gt("deposit_used", 0)
    .not("status", "in", "(canceled,rejected)");
  if (error) throw error;
  return data.map((a) => ({
    id: `use:${a.id}`, activity_id: a.id as string, crew_id: a.crew_ids[0] as string, vendor_id: a.vendor_id as string,
    entry_date: kstDate(a.scheduled_at), amount: -a.deposit_used, reason: `[${a.title}] 업체공급가에서 예치금 사용`, canceled_at: null,
  }));
}

/** 크루·업체별 예치금 잔액. skipActivity = 수정 중인 방송(그 방송이 쓴 금액은 빼지 않고 계산) */
export async function depositBalances(admin: Admin, skipActivity?: string) {
  const [added, uses] = await Promise.all([
    admin.from("crew_adjustments").select("crew_id, vendor_id, amount").not("vendor_id", "is", null).not("crew_id", "is", null).is("canceled_at", null),
    depositUses(admin),
  ]);
  if (added.error) throw added.error;
  const sums = new Map<string, { crew_id: string; vendor_id: string; amount: number }>();
  for (const r of [...added.data, ...uses.filter((u) => u.activity_id !== skipActivity)]) {
    const key = `${r.crew_id}|${r.vendor_id}`;
    sums.set(key, { crew_id: r.crew_id, vendor_id: r.vendor_id, amount: (sums.get(key)?.amount ?? 0) + r.amount });
  }
  return [...sums.values()];
}

/** 저장하려는 예치금 사용액 검사. 문제가 있으면 안내 문구 */
// shortcut: 확인과 저장이 한 트랜잭션이 아니다, 관리자 여러 명이 동시에 예치금을 쓰게 되면 DB 함수로 옮길 것
export async function depositError(admin: Admin, a: { crew_ids: string[]; vendor_id: string | null }, terms: { vendor_payout: number | null; deposit_used: number }, activityId?: string) {
  if (!terms.deposit_used) return null;
  if (!a.vendor_id || a.crew_ids.length !== 1) return "예치금은 브랜드가 지정된 단독 방송에서만 쓸 수 있습니다.";
  if (terms.deposit_used > (terms.vendor_payout ?? 0)) return "예치금 사용액이 업체공급가보다 많습니다.";
  const balance = (await depositBalances(admin, activityId)).find((b) => b.vendor_id === a.vendor_id && b.crew_id === a.crew_ids[0])?.amount ?? 0;
  if (terms.deposit_used > balance) return `예치금 잔액(${balance.toLocaleString("ko-KR")}원)보다 많이 쓸 수 없습니다. 새로고침 후 다시 확인해주세요.`;
  return null;
}
