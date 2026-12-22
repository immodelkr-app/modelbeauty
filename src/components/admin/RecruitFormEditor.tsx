"use client";
// ============================================================
// RecruitFormEditor — 어드민 모집 신청서 항목 편집 (오디션 등 구성형 모집)
// 항목 키는 답변 저장에 쓰이므로 만든 뒤에는 바꾸지 않는다.
// ============================================================

import { FIELD_TYPE_LABEL, type RecruitField, type RecruitFieldType } from "@/lib/recruit-form";

interface Props {
  fields: RecruitField[];
  onChange: (fields: RecruitField[]) => void;
}

const NEEDS_OPTIONS: RecruitFieldType[] = ["select", "checkboxes", "sns"];

export default function RecruitFormEditor({ fields, onChange }: Props) {
  const update = (i: number, patch: Partial<RecruitField>) =>
    onChange(fields.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= fields.length) return;
    const next = [...fields];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const remove = (i: number) => {
    if (!confirm(`"${fields[i].label}" 항목을 삭제할까요? 이미 받은 답변은 화면에 보이지 않게 됩니다.`)) return;
    onChange(fields.filter((_, idx) => idx !== i));
  };
  const add = () =>
    onChange([...fields, { key: `f_${Date.now().toString(36)}`, label: "", type: "text", required: false }]);

  const small: React.CSSProperties = { fontSize: "0.78rem", padding: "0.35rem 0.5rem" };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
      <p style={{ fontSize: "0.75rem", color: "#6b7280", margin: 0 }}>
        이름·연락처는 항상 받고, 참가비가 있으면 환불 계좌 칸이 자동으로 붙습니다. 선택지는 쉼표(,)로 구분하세요.
      </p>
      {fields.map((f, i) => (
        <div key={f.key} style={{ border: "1px solid #e5e7eb", borderRadius: 8, padding: "0.6rem", background: "#fff" }}>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="위로" style={{ ...small, padding: "0 6px", lineHeight: 1.2 }}>▲</button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === fields.length - 1} aria-label="아래로" style={{ ...small, padding: "0 6px", lineHeight: 1.2 }}>▼</button>
            </div>
            <input
              className="admin-input" value={f.label} placeholder="항목 이름 (동의 항목은 동의 문구)"
              onChange={(e) => update(i, { label: e.target.value })} style={{ flex: 1, minWidth: 220, ...small }} aria-label="항목 이름"
            />
            <select
              className="admin-input" value={f.type} aria-label="항목 종류"
              onChange={(e) => update(i, { type: e.target.value as RecruitFieldType })} style={{ width: 140, ...small }}
            >
              {(Object.keys(FIELD_TYPE_LABEL) as RecruitFieldType[]).map((t) => (
                <option key={t} value={t}>{FIELD_TYPE_LABEL[t]}</option>
              ))}
            </select>
            <label style={{ fontSize: "0.78rem", display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}>
              <input type="checkbox" checked={f.required} onChange={(e) => update(i, { required: e.target.checked })} /> 필수
            </label>
            <button type="button" onClick={() => remove(i)} className="admin-btn admin-btn-sm" style={{ color: "#ef4444", borderColor: "#fca5a5" }} aria-label="항목 삭제">삭제</button>
          </div>
          {NEEDS_OPTIONS.includes(f.type) && (
            <input
              className="admin-input" value={(f.options ?? []).join(",")} aria-label="선택지"
              placeholder={f.type === "sns" ? "인스타그램,유튜브,틱톡,기타" : "선택지1,선택지2"}
              onChange={(e) => update(i, { options: e.target.value.split(",") })}
              style={{ marginTop: "0.4rem", ...small }}
            />
          )}
          {f.type !== "consent" && (
            <input
              className="admin-input" value={f.help ?? ""} placeholder="안내 문구 (선택)" aria-label="안내 문구"
              onChange={(e) => update(i, { help: e.target.value })} style={{ marginTop: "0.4rem", ...small }}
            />
          )}
        </div>
      ))}
      <button type="button" onClick={add} className="admin-btn admin-btn-secondary admin-btn-sm" style={{ alignSelf: "flex-start" }}>
        ＋ 항목 추가
      </button>
    </div>
  );
}
