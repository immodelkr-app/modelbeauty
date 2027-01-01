import { getCrew } from "@/lib/auth-crew";
import { NOTICE_COLUMNS, noticeActive, noticeFor, type CrewNotice, type MyNotice } from "@/lib/crew-notice";
import { UUID_RE } from "@/lib/crew-referral";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

/** GET /api/crew/notices - 로그인한 크루가 받는 공지 (최신순) */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const admin = createSupabaseAdmin();
    const [notices, reads] = await Promise.all([
      admin.from("crew_notices").select(NOTICE_COLUMNS).is("deleted_at", null).order("created_at", { ascending: false }),
      admin.from("crew_notice_reads").select("notice_id").eq("crew_id", crew.id),
    ]);
    const error = notices.error ?? reads.error;
    if (error) throw error;
    const read = new Set((reads.data ?? []).map((r) => r.notice_id));
    const data: MyNotice[] = ((notices.data ?? []) as CrewNotice[])
      .filter((n) => noticeFor(n, crew.id))
      .map(({ id, title, body, important, created_at, ends_on }) => ({ id, title, body, important, created_at, isNew: !read.has(id) && noticeActive({ ends_on }) }));
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[GET /api/crew/notices]", err);
    return fail("공지를 불러올 수 없습니다.", 500);
  }
}

/** POST /api/crew/notices - 공지 확인 { id } */
export async function POST(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  try {
    const { id } = (await request.json().catch(() => null)) ?? {};
    if (!UUID_RE.test(id ?? "")) return fail("공지를 선택해주세요.");
    const admin = createSupabaseAdmin();
    const { data: notice, error } = await admin.from("crew_notices").select("crew_ids").eq("id", id).is("deleted_at", null).maybeSingle();
    if (error) throw error;
    if (!notice || !noticeFor(notice, crew.id)) return fail("삭제된 공지입니다. 새로고침해주세요.", 404);
    const { error: rErr } = await admin.from("crew_notice_reads").upsert({ notice_id: id, crew_id: crew.id }, { onConflict: "notice_id,crew_id", ignoreDuplicates: true });
    if (rErr) throw rErr;
    return Response.json({ success: true });
  } catch (err) {
    console.error("[POST /api/crew/notices]", err);
    return fail("확인 처리를 하지 못했습니다. 잠시 후 다시 시도해주세요.", 500);
  }
}
