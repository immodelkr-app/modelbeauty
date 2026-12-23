// ============================================================
// GET  /api/crew/payments — 로그인한 크루 본인이 만든 개인결제 링크 (취소·환불은 관리자만)
// POST /api/crew/payments — 개인결제 링크 생성 { title, amount } (카드만, 포인트 사용 없음)
// ============================================================

import { getCrew } from "@/lib/auth-crew";
import { crewCustomer } from "@/lib/live-order-sheet";
import { parsePersonalPayment } from "@/lib/personal-payments";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .select("id, title, amount, status, created_at, paid_at, refunded_at, customer_name, customer_phone, delivery_memo")
      .eq("crew_id", crew.id)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return Response.json({
      success: true,
      data: data.map(({ customer_name, customer_phone, delivery_memo, paid_at, ...p }) => {
        // 결제한 고객만, 결제 30일 뒤에는 가린다
        const c = p.status === "paid" ? crewCustomer({ customer_name: customer_name ?? "", phone: customer_phone ?? "", address: delivery_memo ?? "", shipped_at: paid_at }) : null;
        return { ...p, paid_at, customer: c && { name: c.name, phone: c.phone, memo: c.address } };
      }),
    });
  } catch (err) {
    console.error("[GET /api/crew/payments]", err);
    return fail("개인결제를 불러올 수 없습니다.", 500);
  }
}

export async function POST(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { data, error: invalid } = parsePersonalPayment(await request.json().catch(() => null));
    if (!data) return fail(invalid!);
    const { data: row, error } = await createSupabaseAdmin().from("personal_payments").insert({ ...data, point_ratio: 0, crew_id: crew.id }).select("id").single();
    if (error) throw error;
    return Response.json({ success: true, data: { id: row.id } });
  } catch (err) {
    console.error("[POST /api/crew/payments]", err);
    return fail("링크를 만들지 못했습니다.", 500);
  }
}
