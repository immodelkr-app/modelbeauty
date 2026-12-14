// ============================================================
// POST /api/pay/[id] — 개인결제 결제 직전 준비 (비회원, 링크만 있으면 호출 가능)
// 결제자 정보(이름·연락처·배송지)를 저장하고 이번 시도용 토스 orderId를 발급.
// 결제창을 닫고 다시 시도해도 되도록 시도마다 새 orderId를 쓴다.
// ============================================================

import { createSupabaseAdmin } from "@/lib/supabase/server";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!UUID_RE.test(id)) {
      return Response.json({ success: false, error: "잘못된 결제 링크입니다." }, { status: 404 });
    }

    const body = (await request.json()) as Record<string, string | undefined>;
    const name = body.name?.trim() ?? "";
    const phone = (body.phone ?? "").replace(/\D/g, "");
    const address = body.address?.trim() ?? "";
    const deliveryMemo = body.deliveryMemo?.trim() ?? "";

    if (!name || name.length > 50) {
      return Response.json({ success: false, error: "이름을 입력해주세요." }, { status: 400 });
    }
    if (!/^01\d{8,9}$/.test(phone)) {
      return Response.json({ success: false, error: "휴대폰 번호를 정확히 입력해주세요." }, { status: 400 });
    }
    if (!address || address.length > 300) {
      return Response.json({ success: false, error: "배송지 주소를 입력해주세요." }, { status: 400 });
    }

    const tossOrderId = `PP${id.replace(/-/g, "")}${Date.now().toString(36)}`;
    const { data, error } = await createSupabaseAdmin()
      .from("personal_payments")
      .update({
        customer_name: name,
        customer_phone: phone,
        address,
        delivery_memo: deliveryMemo.slice(0, 200) || null,
        toss_order_id: tossOrderId,
      })
      .eq("id", id)
      .eq("status", "pending")
      .select("title, amount")
      .single();

    if (error || !data) {
      return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크입니다." }, { status: 400 });
    }

    return Response.json({ success: true, orderId: tossOrderId, title: data.title, amount: data.amount });
  } catch (err) {
    console.error("[POST /api/pay/[id]]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
