import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-admin";
import { createSupabaseAdmin } from "@/lib/supabase/server";
import * as XLSX from "xlsx";
import { decryptText, getApplicationKey } from "@/lib/encryption";
import { formatAnswer, type RecruitField } from "@/lib/recruit-form";

const fmtDate = (v: string | null) => (v ? new Date(v).toLocaleString("ko-KR") : "");

const STATUS_LABEL: Record<string, string> = {
  applied: "심사중",
  selected: "선정됨",
  rejected: "반려됨",
};

/**
 * GET /api/admin/trials/[id]/applicants/excel-download — 캠페인 신청자 목록 엑셀 다운로드
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const notAllowed = await requireAdmin();
  if (notAllowed) return notAllowed;

  try {
    const { id } = await params;
    const admin = createSupabaseAdmin();

    const { data: campaign } = await admin
      .from("trial_campaigns")
      .select("title, form_fields, settings")
      .eq("id", id)
      .single();

    const { data: applicants, error } = await admin
      .from("trial_applications")
      .select("*")
      .eq("campaign_id", id)
      .order("applied_at", { ascending: true });

    if (error) throw error;

    const fields = campaign?.form_fields as RecruitField[] | null;
    if (fields) {
      // 구성형 모집(오디션 등): 신청서 항목 + 환불 계좌 + 처리 현황 (사진은 어드민 화면에서 확인)
      const hasFee = (campaign?.settings?.feeAmount ?? 0) > 0;
      const rows = (applicants ?? []).map((a) => {
        const row: Record<string, string | number> = { "이름": a.applicant_name ?? "", "연락처": a.applicant_phone ?? "" };
        for (const f of fields) if (f.type !== "consent") row[f.label] = formatAnswer(f, a.answers?.[f.key]);
        if (hasFee) {
          row["환불 은행"] = a.refund_bank ?? "";
          row["환불 계좌번호"] = a.refund_account_enc ? decryptText(a.refund_account_enc, getApplicationKey()) : "";
          row["예금주"] = a.refund_holder ?? "";
          row["입금 확인"] = fmtDate(a.deposit_confirmed_at);
          row["환불 완료"] = fmtDate(a.refunded_at);
        }
        row["영상 받음"] = fmtDate(a.video_received_at);
        row["상태"] = a.status;
        row["공개된 결과"] = a.published_status ?? "";
        row["신청일시"] = fmtDate(a.applied_at);
        row["수정일시"] = fmtDate(a.updated_at);
        return row;
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "지원자");
      const buf = XLSX.write(wb, { bookType: "xlsx", type: "buffer" });
      const name = `${(campaign?.title ?? "recruit").replace(/[^\w가-힣-]/g, "_")}_지원자_${new Date().toISOString().slice(0, 10)}.xlsx`;
      return new Response(buf, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="applicants.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        },
      });
    }

    const excelRows = (applicants ?? []).map((a) => ({
      "이름": a.applicant_name ?? "",
      "연락처": a.applicant_phone ?? "",
      "우편번호": a.address_zipcode ?? "",
      "기본주소": a.address_main ?? "",
      "상세주소": a.address_detail ?? "",
      "유튜브 채널": a.youtube_channel ?? "",
      "인스타그램 아이디": a.instagram_id ?? "",
      "기타 링크": a.channel_url ?? "",
      "활동소개": a.message ?? "",
      "상태": STATUS_LABEL[a.status] ?? a.status,
      "신청일시": new Date(a.applied_at).toLocaleString("ko-KR"),
    }));

    const worksheet = XLSX.utils.json_to_sheet(excelRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "체험단신청자");

    worksheet["!cols"] = [
      { wch: 12 }, // 이름
      { wch: 15 }, // 연락처
      { wch: 10 }, // 우편번호
      { wch: 35 }, // 기본주소
      { wch: 20 }, // 상세주소
      { wch: 28 }, // 유튜브 채널
      { wch: 20 }, // 인스타그램 아이디
      { wch: 28 }, // 기타 링크
      { wch: 30 }, // 활동소개
      { wch: 10 }, // 상태
      { wch: 18 }, // 신청일시
    ];

    const excelBuffer = XLSX.write(workbook, { bookType: "xlsx", type: "buffer" });
    const safeTitle = (campaign?.title ?? "trial").replace(/[^\w가-힣-]/g, "_");
    const filename = `${safeTitle}_신청자_${new Date().toISOString().slice(0, 10)}.xlsx`;

    return new Response(excelBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="trial_applicants.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/trials/[id]/applicants/excel-download]", err);
    return NextResponse.json({ success: false, error: "서버 오류" }, { status: 500 });
  }
}
