// @vitest-environment node
// DEC-035 앱 로그인 넘겨주기 덩어리 — 왕복·만료·verifier 불일치·변조 거절. 토큰·비밀값은 가짜다.
import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { HANDOFF_TTL_SECONDS, challengeOf, isChallenge, openHandoff, sealHandoff } =
  await import("./app-handoff");

const secret = "test-secret-not-real";
const verifier = "a".repeat(20) + "B".repeat(23); // 43자 base64url
const challenge = challengeOf(verifier);
const tokens = { accessToken: "access-fake", refreshToken: "refresh-fake" };
const now = Date.UTC(2026, 10, 26, 0, 0, 0);

describe("DEC-035 앱 로그인 넘겨주기", () => {
  test("challenge는 base64url 43자", () => {
    expect(isChallenge(challenge)).toBe(true);
    expect(isChallenge("짧다")).toBe(false);
  });

  test("잠근 덩어리를 같은 verifier로 풀면 토큰이 돌아온다", () => {
    const t = sealHandoff(tokens, challenge, { secret, now });
    expect(t).toMatch(/^[A-Za-z0-9_-]+$/);
    // 주소에 실리는 덩어리에 토큰 평문이 보이지 않는다
    expect(t).not.toContain("access-fake");
    expect(Buffer.from(t, "base64url").toString("latin1")).not.toContain("access-fake");
    expect(openHandoff(t, verifier, { secret, now: now + 1000 })).toEqual(tokens);
  });

  test("만료(120초) 뒤에는 거절", () => {
    const t = sealHandoff(tokens, challenge, { secret, now });
    expect(openHandoff(t, verifier, { secret, now: now + HANDOFF_TTL_SECONDS * 1000 })).toEqual(
      tokens,
    );
    expect(
      openHandoff(t, verifier, { secret, now: now + (HANDOFF_TTL_SECONDS + 1) * 1000 }),
    ).toBeNull();
  });

  test("다른 verifier는 거절", () => {
    const t = sealHandoff(tokens, challenge, { secret, now });
    expect(openHandoff(t, "c".repeat(43), { secret, now })).toBeNull();
    expect(openHandoff(t, "짧은값", { secret, now })).toBeNull();
    expect(openHandoff(t, undefined, { secret, now })).toBeNull();
  });

  test("변조·다른 키·잘못된 형식은 거절", () => {
    const t = sealHandoff(tokens, challenge, { secret, now });
    const raw = Buffer.from(t, "base64url");
    raw[raw.length - 20] ^= 0x01;
    expect(openHandoff(raw.toString("base64url"), verifier, { secret, now })).toBeNull();
    expect(openHandoff(t, verifier, { secret: "other-secret", now })).toBeNull();
    expect(openHandoff("abc", verifier, { secret, now })).toBeNull();
    expect(openHandoff("not base64!", verifier, { secret, now })).toBeNull();
    expect(openHandoff(123, verifier, { secret, now })).toBeNull();
  });

  test("잘못된 challenge로는 잠그지 않는다", () => {
    expect(() => sealHandoff(tokens, "bad", { secret, now })).toThrow();
  });
});
