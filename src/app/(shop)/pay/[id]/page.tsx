// ============================================================
// /pay/[id] — 개인결제창 (비회원 결제, 링크만 있으면 접근)
// ============================================================

import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import PayClient from "./PayClient";

export const dynamic = "force-dynamic";

// 카카오톡·문자로 링크를 공유할 때 나오는 미리보기
const OG_TITLE = "아임모델 라이브 개인결제창";
const OG_DESC = "결제 내용을 확인하고 안전하게 결제해 주세요.";
export const metadata: Metadata = {
  title: { absolute: OG_TITLE },
  description: OG_DESC,
  robots: { index: false, follow: false },
  alternates: { canonical: null }, // 홈 주소를 물려받으면 일부 앱이 홈 미리보기를 보여줌
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: "아임모델 라이브",
    title: OG_TITLE,
    description: OG_DESC,
    images: [{ url: "/og-pay.png", width: 1200, height: 630, alt: OG_TITLE }],
  },
  twitter: { card: "summary_large_image", title: OG_TITLE, description: OG_DESC, images: ["/og-pay.png"] },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PersonalPayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ message?: string }>;
}) {
  const { id } = await params;
  const { message } = await searchParams;
  if (!UUID_RE.test(id)) notFound();

  const { data } = await createSupabaseAdmin()
    .from("personal_payments")
    .select("id, title, amount, status")
    .eq("id", id)
    .single();
  if (!data) notFound();

  return (
    <PayClient
      id={data.id}
      title={data.title}
      amount={data.amount}
      status={data.status}
      failMessage={message ?? null}
    />
  );
}
