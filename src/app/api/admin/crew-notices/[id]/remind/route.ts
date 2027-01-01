import { requireAdmin } from "@/lib/auth-admin";
import { noticeFor } from "@/lib/crew-notice";
import { CREW_HOME_URL, notifyCrews } from "@/lib/crew-notify";
import { UUID_RE } from "@/lib/crew-referral";
import { smsFailText } from "@/lib/sms-error";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status = 400) => Response.json({ success: false, error }, { status });

/** POST /api/admin/crew-notices/[id]/remind - 아직 확인하지 않은 크루에게만 다시 알림 { via: "push" | "sms" } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;
  let via: unknown;
  try {
    const { id } = await params;
    via = (await request.json().catch(() => null))?.via;
    if (!UUID_RE.test(id)) return fail("공지를 선택해주세요.");
    if (via !== "push" && via !== "sms") return fail("발송 방법이 올바르지 않습니다.");
    const admin = createSupabaseAdmin();
    const [notice, crews, reads] = await Promise.all([
      admin.from("crew_notices").select("title, crew_ids").eq("id", id).is("deleted_at", null).maybeSingle(),
      admin.from("live_crews").select("id").is("deleted_at", null),
      admin.from("crew_notice_reads").select("crew_id").eq("notice_id", id),
    ]);
    const error = notice.error ?? crews.error ?? reads.error;
    if (error) throw error;
    const n = notice.data;
    if (!n) return fail("삭제된 공지입니다. 새로고침해주세요.", 404);
    const read = new Set((reads.data ?? []).map((r) => r.crew_id));
    const targets = (crews.data ?? []).map((c) => c.id as string).filter((c) => noticeFor(n, c) && !read.has(c));
    if (!targets.length) return fail("모든 크루가 확인한 공지입니다. 새로고침해주세요.", 409);
    const data = await notifyCrews(admin, targets, via, { title: "📢 확인하지 않은 공지가 있습니다", body: `크루 공지: ${n.title}\n크루 홈에서 확인해주세요.`, linkUrl: CREW_HOME_URL });
    return Response.json({ success: true, data });
  } catch (err) {
    console.error("[POST /api/admin/crew-notices/[id]/remind]", err);
    return fail(via === "sms" ? smsFailText(err) : "알림을 보내지 못했습니다.", 500);
  }
}
