/**
 * 로그인 계정의 전화번호(010…). user_metadata는 본인이 브라우저에서 고칠 수 있어 쓰지 않고,
 * 인증 서버가 관리하는 phone과 가상 이메일({전화번호}@modelbeauty.kr)만 믿는다.
 */
export function sessionPhone(user: { phone?: string | null; email?: string | null }): string | null {
  const digits = (user.phone ?? "").replace(/\D/g, "");
  if (digits) return digits.startsWith("82") ? `0${digits.slice(2)}` : digits;
  return user.email?.match(/^(01\d{8,9})@modelbeauty\.kr$/)?.[1] ?? null;
}
