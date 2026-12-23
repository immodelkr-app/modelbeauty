// ============================================================
// POST /api/sync/live-order-sheet — 구글시트 Apps Script 전용 (SHEET_SYNC_SECRET 인증)
// 원본 주문 시트 전체를 받아 external_live_orders를 통째로 교체한다.
// 새 배치를 먼저 넣고 성공하면 이전 배치를 지운다 → 실패해도 직전 데이터는 남음.
// ============================================================

import { randomUUID } from "node:crypto";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import { CONFIRMED_STATUSES, fixBroadcastDate } from "@/lib/external-activity";
import { parseSheetRow } from "@/lib/live-order-sheet";

const MAX_ROWS = 10000;

export async function POST(request: Request) {
  const secret = process.env.SHEET_SYNC_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  let rows: unknown;
  try {
    rows = (await request.json())?.rows;
  } catch {
    return Response.json({ success: false, error: "JSON 형식 오류" }, { status: 400 });
  }
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) {
    return Response.json({ success: false, error: "rows 배열이 필요합니다." }, { status: 400 });
  }

  const syncId = randomUUID();
  const parsed = rows.map((r) => (Array.isArray(r) ? parseSheetRow(r) : null)).filter((r) => r !== null);

  try {
    const admin = createSupabaseAdmin();
    const { data: activities, error: actErr } = await admin
      .from("crew_external_activities")
      .select("crew_label, scheduled_at, ended_at")
      .in("status", CONFIRMED_STATUSES)
      .order("scheduled_at", { ascending: false });
    if (actErr) throw actErr;
    const records = parsed.map((r) => ({ ...fixBroadcastDate(r, activities), sync_id: syncId }));
    for (let i = 0; i < records.length; i += 1000) {
      const { error } = await admin.from("external_live_orders").insert(records.slice(i, i + 1000));
      if (error) {
        await admin.from("external_live_orders").delete().eq("sync_id", syncId);
        throw error;
      }
    }
    const { error: delErr } = await admin.from("external_live_orders").delete().neq("sync_id", syncId);
    if (delErr) throw delErr;

    return Response.json({ success: true, count: records.length });
  } catch (error) {
    console.error("[POST /api/sync/live-order-sheet]", error);
    return Response.json({ success: false, error: "저장 실패" }, { status: 500 });
  }
}
