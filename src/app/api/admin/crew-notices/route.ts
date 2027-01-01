import { requireAdmin } from "@/lib/auth-admin";
import { NOTICE_COLUMNS, noticeActive, noticeFor, parseNotice, type CrewNotice } from "@/lib/crew-notice";
import { CREW_HOME_URL, notifyCrews } from "@/lib/crew-notify";
import { UUID_RE } from "@/lib/crew-referral";
import { createSupabaseAdmin } from "@/lib/supabase/server";

type Admin = ReturnType<typeof createSupabaseAdmin>;
const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

async function activeCrews(admin: Admin) {
  const { data, error } = await admin.from("live_crews").select("id, name, nickname").is("deleted_at", null).order("created_at");
  if (error) throw error;
  return data.map((c) => ({ id: c.id as string, name: (c.nickname || c.name) as string }));
}

/** GET /api/admin/crew-notices - 공지 목록 + 공지별 확인·미확인 크루 */
export async function GET() {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;
  try {
    const admin = createSupabaseAdmin();
    const [crews, notices, reads] = await Promise.all([
      activeCrews(admin),
      admin.from("crew_notices").select(NOTICE_COLUMNS).is("deleted_at", null).order("created_at", { ascending: false }),
      admin.from("crew_notice_reads").select("notice_id, crew_id"),
    ]);
    const error = notices.error ?? reads.error;
    if (error) throw error;
    const read = new Set((reads.data ?? []).map((r) => `${r.notice_id}|${r.crew_id}`));
    return Response.json({
      success: true,
      data: {
        crews,
        notices: ((notices.data ?? []) as CrewNotice[]).map((n) => {
          const targets = crews.filter((c) => noticeFor(n, c.id));
          return { ...n, active: noticeActive(n), total: targets.length, unread: targets.filter((c) => !read.has(`${n.id}|${c.id}`)).map((c) => c.name) };
        }),
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/crew-notices]", err);
    return fail("공지를 불러올 수 없습니다.", 500);
  }
}

// 공지는 이미 저장됐으므로 알림이 실패해도 예외를 던지지 않는다 (다시 올리면 공지가 두 개가 된다)
async function push(admin: Admin, n: { title: string; body: string; crew_ids: string[] | null }, crewIds: string[]) {
  try {
    return await notifyCrews(admin, crewIds.filter((id) => noticeFor(n, id)), "push", { title: `📢 ${n.title}`, body: n.body.slice(0, 100), linkUrl: CREW_HOME_URL });
  } catch (err) {
    console.error("[crew-notices] 앱 알림 실패", err);
    return { error: true };
  }
}

/** POST /api/admin/crew-notices - 공지 올리기 { title, body, important, crew_ids(null = 전체), ends_on, push }. PATCH = 같은 값 + id */
async function save(request: Request, isNew: boolean) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;
  try {
    const body = await request.json().catch(() => null);
    if (!isNew && !UUID_RE.test(body?.id ?? "")) return fail("공지를 선택해주세요.");
    const admin = createSupabaseAdmin();
    const crewIds = (await activeCrews(admin)).map((c) => c.id);
    const parsed = parseNotice(body, crewIds);
    if ("error" in parsed) return fail(parsed.error);
    const { data, error } = isNew
      ? await admin.from("crew_notices").insert(parsed.data).select("id")
      : await admin.from("crew_notices").update(parsed.data).eq("id", body.id).is("deleted_at", null).select("id");
    if (error) throw error;
    if (!data.length) return fail("삭제된 공지입니다. 새로고침해주세요.", 404);
    return Response.json({ success: true, data: { push: body.push === true ? await push(admin, parsed.data, crewIds) : null } });
  } catch (err) {
    console.error("[SAVE /api/admin/crew-notices]", err);
    return fail("공지를 저장하지 못했습니다.", 500);
  }
}
export const POST = (request: Request) => save(request, true);
export const PATCH = (request: Request) => save(request, false);

/** DELETE /api/admin/crew-notices - 공지 내리기 { id } */
export async function DELETE(request: Request) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;
  try {
    const { id } = (await request.json().catch(() => null)) ?? {};
    if (!UUID_RE.test(id ?? "")) return fail("공지를 선택해주세요.");
    const { error } = await createSupabaseAdmin().from("crew_notices").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) throw error;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[DELETE /api/admin/crew-notices]", err);
    return fail("삭제하지 못했습니다.", 500);
  }
}
