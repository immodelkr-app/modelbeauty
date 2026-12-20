// 모카 서버와 주고받는 서명 문서 (모카 api/_mocaToken.js와 같은 형식, 공유 키 MOCA_TICKET_SECRET)

import { createHmac, timingSafeEqual } from "crypto";

const hmac = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest();

export function signMocaTicket(payload: Record<string, unknown>): string {
  const secret = process.env.MOCA_TICKET_SECRET;
  if (!secret) throw new Error("MOCA_TICKET_SECRET이 설정되지 않았습니다.");
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + 60_000 })).toString("base64url");
  return `${body}.${hmac(body, secret).toString("base64url")}`;
}

/** 서명이 틀리거나 만료되면 null */
export function verifyMocaTicket<T>(ticket: unknown): T | null {
  const secret = process.env.MOCA_TICKET_SECRET;
  if (!secret || typeof ticket !== "string") return null;
  const [body, sig] = ticket.split(".");
  if (!body || !sig) return null;

  const expected = hmac(body, secret);
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return typeof payload.exp === "number" && Date.now() <= payload.exp ? payload : null;
  } catch {
    return null;
  }
}
