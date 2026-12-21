// ============================================================
// POST /api/pay/[id] — 개인결제 결제 직전 준비 (비회원, 링크만 있으면 호출 가능)
// 결제자 정보(이름·연락처·배송지)를 저장하고 이번 시도용 토스 orderId를 발급.
// 결제창을 닫고 다시 시도해도 되도록 시도마다 새 orderId를 쓴다.
// 포인트는 로그인한 본인 것만 쓸 수 있고, 전액 포인트면 토스 없이 여기서 바로 확정한다.
// ============================================================

import { createSupabaseAdmin, createSupabaseServerClient } from "@/lib/supabase/server";
import { deductPoints, getPointBalance } from "@/lib/core-auth";
import { pointError } from "@/lib/personal-pay";
import { trustedMasterUserId } from "@/lib/session-user";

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

    const body = (await request.json()) as {
      name?: string;
      phone?: string;
      address?: string;
      deliveryMemo?: string;
      points?: number;
    };
    const points = body.points ?? 0;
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
    if (address.length > 300) {
      return Response.json({ success: false, error: "배송지 주소가 너무 깁니다." }, { status: 400 });
    }

    const supabase = createSupabaseAdmin();
    const { data: link } = await supabase
      .from("personal_payments")
      .select("amount, point_ratio, bidder_id, pay_due_at")
      .eq("id", id)
      .single();
    if (!link) {
      return Response.json({ success: false, error: "결제 링크를 찾을 수 없습니다." }, { status: 404 });
    }

    let masterUserId: string | null = null;
    if (points !== 0 || link.bidder_id) {
      const { data: { user } } = await (await createSupabaseServerClient()).auth.getUser();
      if (!user) {
        return Response.json({ success: false, error: "로그인해주세요." }, { status: 401 });
      }
      masterUserId = await trustedMasterUserId(user);
    }
    // 경매 낙찰 링크: 낙찰자 본인만, 30분 기한 안에만
    if (link.bidder_id) {
      if (masterUserId !== link.bidder_id) {
        return Response.json({ success: false, error: "낙찰자 본인만 결제할 수 있습니다." }, { status: 403 });
      }
      if (link.pay_due_at && Date.parse(link.pay_due_at) < Date.now()) {
        return Response.json({ success: false, error: "결제 기한(30분)이 지났습니다." }, { status: 400 });
      }
    }
    if (points !== 0 && masterUserId) {
      const { integratedPoints: balance } = await getPointBalance(masterUserId);
      const invalid = pointError(points, link.amount, link.point_ratio, balance);
      if (invalid) return Response.json({ success: false, error: invalid }, { status: 400 });
    }

    const tossOrderId = `PP${id.replace(/-/g, "")}${Date.now().toString(36)}`;
    const { data, error } = await supabase
      .from("personal_payments")
      .update({
        customer_name: name,
        customer_phone: phone,
        address: address || null,
        delivery_memo: deliveryMemo.slice(0, 200) || null,
        toss_order_id: tossOrderId,
        point_amount: points,
        master_user_id: masterUserId,
      })
      .eq("id", id)
      .eq("status", "pending")
      .select("title, amount")
      .single();

    if (error || !data) {
      return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크입니다." }, { status: 400 });
    }

    const cardAmount = data.amount - points;
    if (cardAmount === 0 && masterUserId) {
      // 먼저 '결제완료'로 선점해야 버튼을 두 번 눌러도 포인트가 한 번만 빠진다
      const { data: claimed, error: claimErr } = await supabase
        .from("personal_payments")
        .update({ status: "paid", payment_method: "포인트", paid_at: new Date().toISOString() })
        .eq("id", id)
        .eq("status", "pending")
        .eq("toss_order_id", tossOrderId)
        .select("id");
      if (claimErr) throw claimErr;
      if (!claimed?.length) {
        return Response.json({ success: false, error: "이미 결제됐거나 취소된 링크입니다." }, { status: 400 });
      }
      try {
        await deductPoints({ masterUserId, amount: points, description: `개인결제 포인트 사용 (${data.title})` });
      } catch (err) {
        console.error("[pay] 포인트 차감 실패 → 결제대기로 되돌림:", id, err);
        const { error: undoErr } = await supabase
          .from("personal_payments")
          .update({ status: "pending", payment_method: null, paid_at: null })
          .eq("id", id);
        if (undoErr) console.error("[pay] 되돌리기 실패! 수동 확인 필요:", id, undoErr);
        return Response.json({ success: false, error: "포인트를 사용하지 못했습니다. 다시 시도해주세요." }, { status: 502 });
      }
      return Response.json({ success: true, paid: true });
    }

    return Response.json({ success: true, orderId: tossOrderId, title: data.title, amount: cardAmount });
  } catch (err) {
    console.error("[POST /api/pay/[id]]", err);
    return Response.json({ success: false, error: "서버 오류가 발생했습니다." }, { status: 500 });
  }
}
