// ============================================================
// /pay/[id] — 개인결제창 (비회원 카드 결제, 포인트는 로그인해야 사용)
// ============================================================

import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { createSupabaseAdmin, createSupabaseServerClient } from "@/lib/supabase/server";
import { getPointBalance } from "@/lib/core-auth";
import { trustedMasterUserId } from "@/lib/session-user";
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
    .select("id, title, amount, status, point_ratio, bidder_id, live_auctions(stream_id)")
    .eq("id", id)
    .single();
  if (!data) notFound();

  const { data: { user } } = await (await createSupabaseServerClient()).auth.getUser();
  const me = user ? await trustedMasterUserId(user) : null;

  // 경매 낙찰 링크: 낙찰자 본인만 열 수 있다 (다른 사람에게는 낙찰가를 보여주지 않음)
  if (data.bidder_id) {
    if (!me) redirect(`/login?redirect=/pay/${id}`);
    if (me !== data.bidder_id) notFound();
  }
  const auction = data.live_auctions as unknown as { stream_id: string } | null;

  // null = 로그인 안 함
  let balance: number | null = null;
  if (data.point_ratio > 0 && data.status === "pending") {
    if (me) {
      balance = await getPointBalance(me)
        .then((b) => b.integratedPoints)
        .catch((err) => {
          console.error("[/pay] 포인트 조회 실패:", err);
          return 0; // 조회가 안 돼도 카드 결제는 되게
        });
    }
  }

  return (
    <PayClient
      id={data.id}
      title={data.title}
      amount={data.amount}
      status={data.status}
      failMessage={message ?? null}
      pointRatio={data.point_ratio}
      balance={balance}
      backUrl={auction ? `/live/${auction.stream_id}` : null}
    />
  );
}
