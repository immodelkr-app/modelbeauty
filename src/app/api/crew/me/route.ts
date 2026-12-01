import { NextResponse } from "next/server";
import { getCrew } from "@/lib/auth-crew";

/** GET /api/crew/me - 로그인 계정이 연결된 크루인지 (마이페이지 "크루 홈" 버튼 노출용) */
export async function GET() {
  const crew = await getCrew();
  if (crew instanceof Response) return NextResponse.json({ success: true, data: null });
  return NextResponse.json({ success: true, data: { nickname: crew.nickname } });
}
