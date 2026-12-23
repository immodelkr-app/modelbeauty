// 개인결제 링크 입력 검증 (관리자·크루 공용)

export function parsePersonalPayment(body: any): { data?: { title: string; amount: number }; error?: string } {
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const amount = Number(body?.amount);
  if (!title || title.length > 100) return { error: "결제명을 1~100자로 입력해주세요." };
  // 토스 최소 결제금액 100원
  if (!Number.isInteger(amount) || amount < 100 || amount > 100_000_000) return { error: "금액은 100원 이상 정수로 입력해주세요." };
  return { data: { title, amount } };
}
