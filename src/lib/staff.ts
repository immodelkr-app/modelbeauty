// 부계정 아이디 ↔ Supabase Auth 이메일 변환.
// 회원 가상 이메일(@modelbeauty.kr)과 도메인을 달리해 전화번호 회원으로 인식되지 않게 한다.
const STAFF_DOMAIN = "@staff.modelbeauty.kr";

export const staffEmail = (id: string) => `${id.trim().toLowerCase()}${STAFF_DOMAIN}`;
export const staffId = (email: string) => email.replace(STAFF_DOMAIN, "");
