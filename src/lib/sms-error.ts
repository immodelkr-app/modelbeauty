/** 문자 발송 실패(솔라피 오류)를 관리자가 바로 조치할 수 있는 안내로 바꾼다 */
export function smsFailText(err: unknown): string {
  const e = (err ?? {}) as { _tag?: string; errorCode?: string; errorMessage?: string; message?: string; failedMessageList?: { statusMessage?: string }[] };
  const refused = e.failedMessageList?.[0]?.statusMessage;
  const why = [e._tag, e.errorCode, refused ?? e.errorMessage ?? e.message].join(" ");
  if (/balance|잔액/i.test(why)) return "문자를 보내지 못했습니다. 솔라피 잔액이 부족합니다. 충전한 뒤 다시 보내주세요.";
  if (/signature|api_?key|memberid|unauthorized|forbidden|SOLAPI_/i.test(why)) return "문자를 보내지 못했습니다. 솔라피 인증키 문제이며 고객 번호 문제가 아닙니다. Vercel의 솔라피 키를 확인해주세요.";
  if (refused) return `문자를 보내지 못했습니다. 솔라피가 거절한 이유: ${refused}`;
  if (e._tag === "NetworkError" || e._tag === "ServerError") return "문자를 보내지 못했습니다. 솔라피 연결이 원활하지 않습니다. 잠시 후 다시 시도해주세요.";
  return `문자를 보내지 못했습니다.${e.errorMessage ? ` 솔라피 안내: ${e.errorMessage}` : " 잠시 후 다시 시도해주세요."}`;
}
