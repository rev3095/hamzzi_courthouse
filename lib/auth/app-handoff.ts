import "server-only";
// 앱(Capacitor) Google 로그인 넘겨주기 (DEC-035 확장). 바깥 브라우저에서 만든 로그인 세션을 앱으로 옮길 때 쓰는 "한 번 쓰는 덩어리".
// - 덩어리 = AES-256-GCM으로 잠근 { 토큰 두 개, challenge, 만료 시각 }. 주소(hamzzi://auth?t=…)에는 이 잠긴 덩어리만 싣고 토큰 평문은 두지 않는다.
// - 잠금 키는 서버 비밀값(SUPABASE_SERVICE_ROLE_KEY)에서 HKDF로 따로 만든다 — 비밀값 자체를 키로 쓰지 않는다.
// - 덩어리를 푸는 쪽(POST /auth/app-session)은 앱이 처음에 만든 verifier를 함께 받아 sha256(verifier) === challenge를 확인한다.
//   그래서 주소가 다른 앱에 새어도 verifier가 없으면 쓸 수 없다. DB에 "사용함" 표시를 남기지 않으므로 만료(120초) 전에는
//   같은 덩어리를 다시 쓸 수 있지만, 그것도 verifier를 가진 앱 자신만 할 수 있다.
// 키·토큰·덩어리는 로그에 남기지 않는다(F-007).
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/** 덩어리가 유효한 시간(초) */
export const HANDOFF_TTL_SECONDS = 120;
const HKDF_INFO = "hamzzi-app-handoff-v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** base64url 43자 = 32바이트 값(challenge = sha256 결과) */
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
/** verifier는 32바이트 무작위 값의 base64url(43자). PKCE처럼 128자까지 받는다 */
const VERIFIER_RE = /^[A-Za-z0-9_-]{43,128}$/;

export type HandoffTokens = { accessToken: string; refreshToken: string };
type Sealed = { a: string; r: string; c: string; e: number };

export const isChallenge = (c: unknown): c is string =>
  typeof c === "string" && CHALLENGE_RE.test(c);
export const isVerifier = (v: unknown): v is string => typeof v === "string" && VERIFIER_RE.test(v);

/** challenge = base64url(sha256(verifier)) — 앱(mobile/src/auth.ts)과 같은 계산 */
export const challengeOf = (verifier: string) =>
  createHash("sha256").update(verifier, "utf8").digest("base64url");

/** 서버 비밀값. 없으면 예외(호출한 라우트가 실패 응답으로 바꾼다) */
export function handoffSecret(): string {
  const s = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!s) throw new Error("handoff_secret_missing");
  return s;
}

const keyFrom = (secret: string) =>
  Buffer.from(hkdfSync("sha256", secret, Buffer.alloc(0), HKDF_INFO, 32));

type Opts = { secret?: string; now?: number };

/** 토큰 두 개와 challenge를 잠가 주소에 실을 수 있는 base64url 덩어리로 만든다 */
export function sealHandoff(tokens: HandoffTokens, challenge: string, opts: Opts = {}): string {
  if (!isChallenge(challenge)) throw new Error("bad_challenge");
  const now = opts.now ?? Date.now();
  const body: Sealed = {
    a: tokens.accessToken,
    r: tokens.refreshToken,
    c: challenge,
    e: Math.floor(now / 1000) + HANDOFF_TTL_SECONDS,
  };
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(opts.secret ?? handoffSecret()), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(body), "utf8"), cipher.final()]);
  return Buffer.concat([iv, enc, cipher.getAuthTag()]).toString("base64url");
}

/**
 * 덩어리를 풀어 토큰을 돌려준다. 변조·다른 키·만료·verifier 불일치는 모두 null (이유를 밖에 알리지 않는다).
 */
export function openHandoff(
  blob: unknown,
  verifier: unknown,
  opts: Opts = {},
): HandoffTokens | null {
  if (typeof blob !== "string" || blob.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(blob)) return null;
  if (!isVerifier(verifier)) return null;
  const raw = Buffer.from(blob, "base64url");
  if (raw.length <= IV_BYTES + TAG_BYTES) return null;
  let body: Sealed;
  try {
    const iv = raw.subarray(0, IV_BYTES);
    const tag = raw.subarray(raw.length - TAG_BYTES);
    const enc = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", keyFrom(opts.secret ?? handoffSecret()), iv);
    decipher.setAuthTag(tag);
    body = JSON.parse(Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8"));
  } catch {
    return null;
  }
  if (
    !body ||
    typeof body.a !== "string" ||
    typeof body.r !== "string" ||
    !isChallenge(body.c) ||
    typeof body.e !== "number"
  )
    return null;
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  if (now > body.e) return null;
  const want = Buffer.from(body.c, "utf8");
  const got = Buffer.from(challengeOf(verifier), "utf8");
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return { accessToken: body.a, refreshToken: body.r };
}
