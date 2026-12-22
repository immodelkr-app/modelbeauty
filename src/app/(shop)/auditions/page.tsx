// /auditions — 오디션 홍보용 짧은 주소 → 모집 페이지의 오디션 탭
import { redirect } from "next/navigation";

export default function AuditionsPage() {
  redirect("/trials?kind=audition");
}
