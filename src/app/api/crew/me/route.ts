import { NextResponse } from "next/server";
import { getCrew } from "@/lib/auth-crew";

/** GET /api/crew/me - 로그인 계정이 연결된 크루인지 (하단 크루 메뉴·마이페이지 바로가기 노출, 로그인 후 크루 홈 이동용) */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return NextResponse.json({ success: true, data: null });
  return NextResponse.json({ success: true, data: { nickname: crew.nickname } });
}
