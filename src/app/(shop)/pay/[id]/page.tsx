// ============================================================
// /pay/[id] — 개인결제창 (비회원 결제, 링크만 있으면 접근)
// ============================================================

import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import PayClient from "./PayClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "개인결제", robots: { index: false, follow: false } };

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
