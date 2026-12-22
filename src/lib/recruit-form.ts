// ============================================================
// 구성형 모집 신청서 (오디션 등) — 항목 정의·템플릿·답변 검증
// 브라우저와 서버 양쪽에서 쓰므로 Node 전용 모듈을 import하지 않는다.
// ============================================================

export type RecruitFieldType =
  | "text"
  | "textarea"
  | "number"
  | "select"
  | "checkboxes"
  | "image"
  | "sns"
  | "video"
  | "consent";

export interface RecruitField {
  key: string;
  label: string;
  type: RecruitFieldType;
  required: boolean;
  help?: string;
  options?: string[]; // select / checkboxes / sns(플랫폼 목록)
}

export interface RecruitSettings {
  feeAmount?: number;
  feeAccount?: string; // 참가비 입금 계좌 (공개 안내)
  videoEmail?: string; // 영상 받을 메일 주소
  stageMessages?: Record<string, string>; // 단계 라벨 → 지원자에게 보여줄 결과 문구
  announcementTitle?: string; // 결과 발표 공지 제목
  announcementBody?: string;
}

export interface SnsValue {
  [platform: string]: { id: string; followers: number | null };
}
export interface VideoValue {
  method: "link" | "email";
  link?: string;
}

export const FIELD_TYPE_LABEL: Record<RecruitFieldType, string> = {
  text: "한 줄 글",
  textarea: "여러 줄 글",
  number: "숫자",
  select: "하나 선택",
  checkboxes: "여러 개 선택",
  image: "사진 첨부",
  sns: "SNS 계정",
  video: "영상 (링크/메일)",
  consent: "동의 체크",
};

export const KIND_LABEL: Record<"trial" | "audition", string> = {
  trial: "체험단",
  audition: "오디션",
};

export const AUDITION_STAGES = ["접수", "1차 합격", "1차 불합격", "최종 합격", "예비 호스트", "불합격"];

export const AUDITION_STAGE_MESSAGES: Record<string, string> = {
  "1차 합격": "🎉 1차 서류 심사에 합격하셨어요! 배정 브랜드와 제품은 문자로 안내드릴게요.",
  "1차 불합격": "아쉽게도 1차 서류 심사에 합격하지 못했어요. 참가비는 안내된 환불 계좌로 전액 돌려드립니다.",
  "최종 합격": "🎉 최종 합격을 축하드려요! 아임모델 라이브 호스트 등록을 위해 곧 연락드릴게요.",
  "예비 호스트": "예비 호스트로 선정되셨어요. 호스트 자리가 생기면 가장 먼저 연락드릴게요.",
  "불합격": "아쉽게도 이번 오디션에서는 함께하지 못하게 되었어요. 지원해 주셔서 감사합니다.",
};

const DAYS = ["월", "화", "수", "목", "금", "토", "일"];

export const AUDITION_TEMPLATE: RecruitField[] = [
  { key: "category", label: "지원 카테고리", type: "select", required: true, options: ["뷰티 (색조 화장품)", "패션 (의류·안경 등)"] },
  { key: "career_months", label: "라이브 방송 활동 경력 (개월)", type: "number", required: true, help: "지원 자격: 활동 6개월 이상" },
  { key: "broadcast_count", label: "라이브 방송 횟수 (회)", type: "number", required: true, help: "지원 자격: 방송 10회 이상" },
  { key: "career_detail", label: "주요 방송 경력", type: "textarea", required: true, help: "방송한 플랫폼, 판매한 브랜드·제품 등을 적어주세요." },
  { key: "available_days", label: "방송 가능 요일", type: "checkboxes", required: true, options: DAYS, help: "정확하지 않아도 괜찮아요. 대략적으로 골라 주시면 합격 후 일정을 다시 맞춰요." },
  { key: "available_times", label: "방송 가능 시간대", type: "checkboxes", required: true, options: ["오전", "오후", "저녁", "심야"], help: "정확하지 않아도 괜찮아요." },
  { key: "schedule_memo", label: "일정 메모", type: "textarea", required: false },
  { key: "sns", label: "SNS 계정", type: "sns", required: true, options: ["인스타그램", "유튜브", "틱톡", "기타"], help: "운영 중인 SNS를 체크하고 아이디나 링크를 적어주세요." },
  { key: "photo_face", label: "사진 — 얼굴 정면", type: "image", required: true },
  { key: "photo_full", label: "사진 — 전신", type: "image", required: true },
  { key: "intro_video", label: "1분 자기소개 영상", type: "video", required: true },
  { key: "consent_privacy", label: "오디션 진행을 위한 개인정보(이름·연락처·사진·경력·계좌) 수집·이용에 동의합니다. 오디션 종료 후 1년간 보관 후 파기합니다.", type: "consent", required: true },
  { key: "consent_refund", label: "참가비 환불 규정에 동의합니다. (1차 서류 탈락 시 전액 환불, 2차 오디션 진행 후 환불 불가)", type: "consent", required: true },
  { key: "consent_image", label: "오디션 라이브 방송 영상·사진을 아임모델 라이브 및 참여 브랜드의 홍보 목적으로 사용하는 것에 동의합니다.", type: "consent", required: true },
];

/** 템플릿을 그대로 공유하지 않도록 깊은 복사 */
export function cloneFields(fields: RecruitField[]): RecruitField[] {
  return fields.map((f) => ({ ...f, options: f.options ? [...f.options] : undefined }));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 어드민이 보낸 항목 구성을 정리한다. 잘못된 항목은 에러. */
export function sanitizeFields(raw: unknown): { fields?: RecruitField[]; error?: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: "신청서 항목이 비어 있습니다." };
  const seen = new Set<string>();
  const fields: RecruitField[] = [];
  for (const r of raw) {
    if (!isObj(r)) return { error: "신청서 항목 형식이 올바르지 않습니다." };
    const key = String(r.key ?? "").trim();
    const label = String(r.label ?? "").trim();
    const type = r.type as RecruitFieldType;
    if (!key || !/^[a-z0-9_]+$/.test(key)) return { error: `항목 키가 올바르지 않습니다: ${key || "(빈 값)"}` };
    if (seen.has(key)) return { error: `항목 키가 중복됩니다: ${key}` };
    if (!label) return { error: "항목 이름을 입력해주세요." };
    if (!(type in FIELD_TYPE_LABEL)) return { error: `알 수 없는 항목 종류: ${String(r.type)}` };
    const options = Array.isArray(r.options) ? r.options.map((o) => String(o).trim()).filter(Boolean) : undefined;
    if ((type === "select" || type === "checkboxes" || type === "sns") && (!options || options.length === 0)) {
      return { error: `"${label}" 항목에 선택지를 입력해주세요.` };
    }
    seen.add(key);
    fields.push({ key, label, type, required: r.required === true, help: r.help ? String(r.help).trim() || undefined : undefined, options });
  }
  return { fields };
}

/**
 * 지원자 답변 검증. 정의되지 않은 키는 버린다.
 * imagePathPrefix: 사진 경로는 본인 폴더(`{masterUserId}/`)로 시작해야 한다 (남의 파일 연결 방지).
 */
export function validateAnswers(
  fields: RecruitField[],
  raw: unknown,
  imagePathPrefix: string
): { answers?: Record<string, unknown>; error?: string } {
  const input = isObj(raw) ? raw : {};
  const answers: Record<string, unknown> = {};

  for (const f of fields) {
    const v = input[f.key];
    const missing = () => ({ error: `"${f.label}" 항목을 입력해주세요.` });

    switch (f.type) {
      case "text":
      case "textarea": {
        const s = typeof v === "string" ? v.trim().slice(0, f.type === "text" ? 200 : 3000) : "";
        if (!s) { if (f.required) return missing(); break; }
        answers[f.key] = s;
        break;
      }
      case "number": {
        if (v === "" || v === null || v === undefined) { if (f.required) return missing(); break; }
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 100000000) return { error: `"${f.label}"에는 0 이상의 숫자를 입력해주세요.` };
        answers[f.key] = Math.floor(n);
        break;
      }
      case "select": {
        const s = typeof v === "string" ? v : "";
        if (!s) { if (f.required) return missing(); break; }
        if (!f.options?.includes(s)) return { error: `"${f.label}" 선택값이 올바르지 않습니다.` };
        answers[f.key] = s;
        break;
      }
      case "checkboxes": {
        const arr = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!f.options?.includes(x)) : [];
        if (arr.length === 0) { if (f.required) return { error: `"${f.label}"을(를) 하나 이상 골라주세요.` }; break; }
        answers[f.key] = Array.from(new Set(arr));
        break;
      }
      case "image": {
        const s = typeof v === "string" ? v : "";
        if (!s) { if (f.required) return { error: `"${f.label}"을(를) 첨부해주세요.` }; break; }
        if (!s.startsWith(imagePathPrefix) || s.includes("..")) return { error: `"${f.label}" 첨부 파일이 올바르지 않습니다. 다시 올려주세요.` };
        answers[f.key] = s;
        break;
      }
      case "sns": {
        const out: SnsValue = {};
        if (isObj(v)) {
          for (const p of f.options ?? []) {
            const item = v[p];
            if (!isObj(item)) continue;
            const id = typeof item.id === "string" ? item.id.trim().slice(0, 300) : "";
            if (!id) return { error: `${p} 아이디나 링크를 입력해주세요.` };
            const fRaw = item.followers;
            const followers = fRaw === "" || fRaw === null || fRaw === undefined ? null : Number(fRaw);
            if (followers !== null && (!Number.isFinite(followers) || followers < 0)) return { error: `${p} 팔로워 수는 숫자로 입력해주세요.` };
            out[p] = { id, followers: followers === null ? null : Math.floor(followers) };
          }
        }
        if (Object.keys(out).length === 0) { if (f.required) return { error: `"${f.label}"을(를) 하나 이상 체크해주세요.` }; break; }
        answers[f.key] = out;
        break;
      }
      case "video": {
        if (!isObj(v) || (v.method !== "link" && v.method !== "email")) { if (f.required) return { error: `"${f.label}"을(를) 링크로 넣거나 메일로 보내주세요.` }; break; }
        if (v.method === "link") {
          const link = typeof v.link === "string" ? v.link.trim() : "";
          if (!/^https?:\/\/\S+$/.test(link)) return { error: "영상 링크는 https:// 로 시작하는 주소를 붙여 넣어 주세요." };
          answers[f.key] = { method: "link", link: link.slice(0, 500) } satisfies VideoValue;
        } else {
          answers[f.key] = { method: "email" } satisfies VideoValue;
        }
        break;
      }
      case "consent": {
        if (v !== true) { if (f.required) return { error: `필수 동의 항목에 동의해주세요: ${f.label.slice(0, 30)}…` }; break; }
        answers[f.key] = true;
        break;
      }
    }
  }
  return { answers };
}

/** 어드민 목록·엑셀용 사람이 읽는 값 */
export function formatAnswer(f: RecruitField, v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  switch (f.type) {
    case "checkboxes":
      return Array.isArray(v) ? v.join(", ") : "";
    case "sns":
      return isObj(v)
        ? Object.entries(v as SnsValue).map(([p, s]) => `${p}: ${s.id}${s.followers !== null ? ` (${s.followers.toLocaleString()}명)` : ""}`).join(" / ")
        : "";
    case "video": {
      const vv = v as VideoValue;
      return vv.method === "link" ? vv.link ?? "" : "메일로 보냄";
    }
    case "image":
      return "첨부됨";
    case "consent":
      return v === true ? "동의" : "";
    default:
      return String(v);
  }
}

/** 오디션 지원 자격(6개월·10회) 미달 여부 — 해당 항목이 있을 때만 판단 */
export function isBelowAuditionQualification(answers: Record<string, unknown> | null | undefined): boolean {
  if (!answers) return false;
  const months = answers.career_months;
  const count = answers.broadcast_count;
  return (typeof months === "number" && months < 6) || (typeof count === "number" && count < 10);
}

/** 모집 카드 배지: 오디션은 참가비, 체험단은 무료/참가비 (서버·클라이언트 공용) */
export function campaignBadge(c: {
  kind?: "trial" | "audition";
  campaignType: "free" | "paid";
  price: number;
  settings?: RecruitSettings | null;
}): string {
  if (c.kind === "audition") {
    const fee = c.settings?.feeAmount ?? 0;
    return fee > 0 ? `오디션 · 참가비 ${fee.toLocaleString()}원` : "오디션";
  }
  return c.campaignType === "free" ? "무료 체험단" : `참가비 ${c.price.toLocaleString()}원`;
}
