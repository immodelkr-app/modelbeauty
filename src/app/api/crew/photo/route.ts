import { getCrew } from "@/lib/auth-crew";
import { parseCover } from "@/lib/external-activity";
import { createSupabaseAdmin } from "@/lib/supabase/server";

const fail = (error: string, status: number) => Response.json({ success: false, error }, { status });

/** GET /api/crew/photo - 내 고정 사진 */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  const { data, error } = await createSupabaseAdmin().from("live_crews").select("photo_url").eq("id", crew.id).single();
  if (error) {
    console.error("[GET /api/crew/photo]", error);
    return fail("사진을 불러올 수 없습니다.", 500);
  }
  return Response.json({ success: true, data: { photoUrl: data.photo_url } });
}

/** PUT /api/crew/photo - 고정 사진 바꾸기 { photoUrl } (빈값 = 빼기). 파일은 /api/admin/upload로 먼저 올린다 */
export async function PUT(request: Request) {
  const crew = await getCrew();
  if (crew instanceof Response) return crew;
  const photo_url = parseCover((await request.json().catch(() => null))?.photoUrl);
  if (photo_url === undefined) return fail("사진을 다시 올려주세요.", 400);
  const { error } = await createSupabaseAdmin().from("live_crews").update({ photo_url }).eq("id", crew.id);
  if (error) {
    console.error("[PUT /api/crew/photo]", error);
    return fail("사진을 저장하지 못했습니다.", 500);
  }
  return Response.json({ success: true });
}
