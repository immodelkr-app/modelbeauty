import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { loadCrewBroadcasts } from "@/lib/crew-broadcasts";
import { addMonth, crewMonth, hasSettlement, monthKey } from "@/lib/crew-month";
import { CREW_HOME_URL, CREW_NOTIFY_VIA, notifyCrews } from "@/lib/crew-notify";
import { UUID_RE } from "@/lib/crew-referral";
import { toDate } from "@/lib/live-order-sheet";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

type Amounts = { year_month: string; fee: number; tax: number; adjust: number; carry: number; net: number; pay_date: string };
const closingMessage = (c: Amounts) => ({
  title: `${Number(c.year_month.slice(5))}월 정산이 마감되었습니다`,
  body: [
    `${Number(c.year_month.slice(5))}월 방송 정산금 ${won(c.fee - c.tax)}`,
    c.adjust ? `환불·차감 ${won(c.adjust)}` : "",
    c.carry ? `지난달 이월 ${won(c.carry)}` : "",
    c.net > 0 ? `지급액 ${won(c.net)} (${Number(c.pay_date.slice(5, 7))}/${Number(c.pay_date.slice(8))} 지급 예정)` : c.net < 0 ? `이번 달 지급 없음, ${won(c.net)}은 다음 달로 이월` : "이번 달 지급 없음",
  ].filter(Boolean).join(" · "),
  linkUrl: CREW_HOME_URL,
});

/**
 * POST /api/admin/crew-closings - 월 정산 마감 { yearMonth, payDate, expected: { 크루id: 화면에서 본 지급액 } }
 * 전체 크루를 한 번에 저장(전부 아니면 전무)하고 앱 알림을 보낸다. 화면에서 본 금액과 다르면 저장하지 않는다
 */
export async function POST(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const body = await request.json();
    const key = String(body?.yearMonth ?? "");
    const pay_date = toDate(body?.payDate);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) return fail("정산 월을 선택해주세요.");
    if (key >= monthKey()) return fail("아직 끝나지 않은 달은 마감할 수 없습니다.");
    if (!pay_date) return fail("지급 예정일을 입력해주세요.");

    const admin = createSupabaseAdmin();
    const { data: crews, error } = await admin.from("live_crews").select("id, name, nickname, deleted_at");
    if (error) throw error;
    const results = (await Promise.all(crews.map(async (c) => {
      const { broadcasts, adjustments, closings } = await loadCrewBroadcasts(admin, c.id);
      return { crew: c, closings, m: crewMonth(broadcasts, key, adjustments, closings) };
    }))).filter((r) => !r.crew.deleted_at || r.closings.length || hasSettlement(r.m));

    if (results.some((r) => r.m.closing)) return fail("이미 마감한 달입니다. 새로고침해주세요.", 409);
    // 건너뛰고 마감하면 이월과 정정이 빠진다
    const last = results.flatMap((r) => r.closings.map((c) => c.year_month)).sort().at(-1);
    if (last && addMonth(last, 1) !== key) return fail(`${addMonth(last, 1)} 정산을 먼저 마감해주세요.`, 409);
    const expected = body?.expected ?? {};
    if (!results.length || Object.keys(expected).length !== results.length || results.some((r) => expected[r.crew.id] !== r.m.net)) return fail("확인하신 뒤 금액이 바뀌었습니다. 새로고침해서 다시 확인해주세요.", 409);

    const rows = results.map(({ crew, m }) => ({ crew_id: crew.id, year_month: key, crew_sales: m.crewSales, fee: m.fee, tax: m.tax, adjust: m.adjust, carry: m.carry, net: m.net, lines: m.lines, entries: m.entries, pay_date }));
    const { error: iErr } = await admin.from("crew_closings").insert(rows);
    if (iErr?.code === "23505") return fail("이미 마감한 달입니다. 새로고침해주세요.", 409);
    if (iErr) throw iErr;

    // 알림이 실패해도 마감은 유지하고, 못 받은 크루를 알려준다
    const missed: string[] = [];
    for (const [i, r] of results.entries()) {
      if (r.crew.deleted_at || !hasSettlement(r.m)) continue;
      const sent = await notifyCrews(admin, [r.crew.id], "push", closingMessage(rows[i])).then((x) => x.sent, (e) => { console.error("[crew-closings notify]", e); return 0; });
      if (!sent) missed.push(r.crew.nickname || r.crew.name);
    }
    return NextResponse.json({ success: true, data: { missed } });
  } catch (error) {
    console.error("[POST /api/admin/crew-closings]", error);
    return fail("마감하지 못했습니다. 새로고침해서 상태를 확인해주세요.", 500);
  }
}

/** PATCH /api/admin/crew-closings - { id, action: "paid" | "unpaid" } 지급완료 표시, { id, action: "notify", via } 정산 알림 다시 보내기 */
export async function PATCH(request: NextRequest) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id, action, via } = await request.json();
    if (!UUID_RE.test(id ?? "")) return fail("정산을 선택해주세요.");
    const admin = createSupabaseAdmin();

    if (action === "notify") {
      if (!CREW_NOTIFY_VIA.includes(via)) return fail("발송 방법이 올바르지 않습니다.");
      const { data: row, error } = await admin.from("crew_closings").select("crew_id, year_month, fee, tax, adjust, carry, net, pay_date").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!row) return fail("정산을 찾을 수 없습니다.", 404);
      const { sent } = await notifyCrews(admin, [row.crew_id], via, closingMessage(row));
      return sent ? NextResponse.json({ success: true }) : fail("크루에게 도착하지 않았습니다. 다른 방법으로 보내주세요.", 502);
    }
    if (action !== "paid" && action !== "unpaid") return fail("요청이 올바르지 않습니다.");
    const paid = action === "paid";
    const query = admin.from("crew_closings").update({ paid_at: paid ? new Date().toISOString() : null }).eq("id", id).gt("net", 0);
    const { data, error } = await (paid ? query.is("paid_at", null) : query.not("paid_at", "is", null)).select("id");
    if (error) throw error;
    if (!data.length) return fail("이미 처리된 정산입니다. 새로고침해주세요.", 409);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PATCH /api/admin/crew-closings]", error);
    return fail("처리에 실패했습니다.", 500);
  }
}
