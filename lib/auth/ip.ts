// 비로그인 남용 방지용 IP 해시 (DEC-010). 원본 IP는 저장·로그·응답 어디에도 남기지 않는다.
import { createHmac } from "node:crypto";

/** 프록시(Vercel 등)가 넣는 헤더에서 클라이언트 IP. 첫 항목이 원래 클라이언트다 */
export function clientIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = forwarded || headers.get("x-real-ip")?.trim() || "";
  return ip || null;
}

/**
 * 상한을 셀 네트워크 단위. IPv4는 주소 그대로, IPv6는 앞 64비트(/64)로 묶는다 —
 * 한 가입자·서버가 /64 안에서 주소를 바꿔 가며 IP 상한을 피하지 못하게 한다 (공개 전 점검 2026-12-03).
 * IPv4를 담은 IPv6(::ffff:1.2.3.4)는 IPv4로 본다. 읽지 못하는 꼴은 그대로 둔다.
 */
export function networkKey(ip: string): string {
  const raw = ip.trim().replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!raw.includes(":")) return raw;
  const mapped = /^(?:0*:)*:?ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(raw);
  if (mapped) return mapped[1];
  const halves = raw.toLowerCase().split("::");
  if (halves.length > 2) return raw;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (tail.some((h) => h.includes("."))) return raw;
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [...head, ...Array<string>(Math.max(fill, 0)).fill("0"), ...tail];
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return raw;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

/** HMAC-SHA256(네트워크 단위, salt). salt(ANON_IP_SALT)가 없으면 해시를 만들지 않는다 → IP 상한 미적용 */
export function hashIp(ip: string | null, salt: string | undefined): string | null {
  if (!ip || !salt) return null;
  return createHmac("sha256", salt).update(networkKey(ip)).digest("hex");
}

/**
 * 요청 IP의 솔트 해시 (레이트 리밋·남용 방지 공통). 솔트가 없으면 개발에서는 null(상한 끔),
 * production에서는 오류 — 상한이 조용히 꺼지지 않게 한다 (CLAUDE.md 환경변수 ANON_IP_SALT)
 */
export function requestIpHash(headers: Headers, env = process.env): string | null {
  const salt = env.ANON_IP_SALT;
  if (!salt && env.NODE_ENV === "production") {
    throw new Error("환경변수 ANON_IP_SALT이(가) 없습니다.");
  }
  return hashIp(clientIp(headers), salt);
}
