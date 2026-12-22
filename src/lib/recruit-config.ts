// ============================================================
// 어드민 모집 생성/수정 body → trial_campaigns 컬럼 (kind, form_fields, stages, settings)
// body에 있는 키만 반영한다 (PATCH 부분 수정 호환).
// ============================================================

import { sanitizeFields, type RecruitSettings } from "@/lib/recruit-form";

export function parseRecruitConfig(body: Record<string, unknown>): { update: Record<string, unknown>; error?: string } {
  const update: Record<string, unknown> = {};

  if (body.kind !== undefined) {
    if (body.kind !== "trial" && body.kind !== "audition") return { update, error: "모집 유형이 올바르지 않습니다." };
    update.kind = body.kind;
  }

  if (body.formFields !== undefined) {
    if (body.formFields === null) {
      update.form_fields = null; // 기존 체험단 고정 양식
    } else {
      const { fields, error } = sanitizeFields(body.formFields);
      if (error) return { update, error };
      update.form_fields = fields;
    }
  }

  if (body.stages !== undefined) {
    if (body.stages === null) {
      update.stages = null;
    } else {
      const stages = Array.isArray(body.stages)
        ? Array.from(new Set(body.stages.map((s) => String(s).trim()).filter(Boolean)))
        : [];
      if (stages.length < 2) return { update, error: "진행 단계는 2개 이상 입력해주세요." };
      update.stages = stages;
    }
  }

  if (body.settings !== undefined) {
    const s = (body.settings ?? {}) as Record<string, unknown>;
    const feeAmount = Math.max(0, Math.floor(Number(s.feeAmount) || 0));
    const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const stageMessages: Record<string, string> = {};
    if (s.stageMessages && typeof s.stageMessages === "object") {
      for (const [k, v] of Object.entries(s.stageMessages as Record<string, unknown>)) {
        const msg = str(v, 500);
        if (msg) stageMessages[k.slice(0, 50)] = msg;
      }
    }
    const videoEmail = str(s.videoEmail, 200);
    if (videoEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(videoEmail)) {
      return { update, error: "영상 받을 메일 주소 형식이 올바르지 않습니다." };
    }
    if (feeAmount > 0 && !str(s.feeAccount, 200)) {
      return { update, error: "참가비를 받으려면 입금 계좌를 입력해주세요." };
    }
    const settings: RecruitSettings = {
      feeAmount,
      feeAccount: str(s.feeAccount, 200),
      videoEmail,
      stageMessages,
      announcementTitle: str(s.announcementTitle, 100),
      announcementBody: str(s.announcementBody, 2000),
    };
    update.settings = settings;
  }

  return { update };
}
