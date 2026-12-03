// @vitest-environment node
// DEC-035 앱 로그인: POST /auth/app-session · POST /auth/app-logout · GET /app-login/done. 인증 서버·토큰·비밀값은 가짜다.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));
const supa = vi.hoisted(() => ({
  setSession: vi.fn(),
  signOut: vi.fn(),
  getUser: vi.fn(),
  getSession: vi.fn(),
}));
const jar = vi.hoisted(() => ({
  list: [] as { name: string; value: string }[],
  deleted: [] as string[],
}));
vi.mock("@/lib/supabase/server", () => ({
  createUserClient: async () => ({ auth: supa }),
  createServiceClient: () => ({}),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => jar.list,
    delete: (name: string) => void jar.deleted.push(name),
  }),
}));

const { challengeOf, sealHandoff } = await import("@/lib/auth/app-handoff");
const { POST: sessionPost } = await import("@/app/api/v1/auth/app-session/route");
const { POST: logoutPost } = await import("@/app/api/v1/auth/app-logout/route");
const { GET: doneGet } = await import("@/app/app-login/done/route");
const { NextRequest } = await import("next/server");

const verifier = "v".repeat(43);
const challenge = challengeOf(verifier);
const tokens = { accessToken: "access-fake", refreshToken: "refresh-fake" };

const postReq = (path: string, body: unknown) =>
  new Request(`https://hz.test/api/v1${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  jar.list = [];
  jar.deleted = [];
  vi.stubEnv("NEXT_PUBLIC_GOOGLE_LOGIN", "1");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-fake");
});
afterEach(() => vi.unstubAllEnvs());

describe("DEC-035 POST /auth/app-session", () => {
  test("맞는 verifier면 세션을 심고 토큰은 본문에 싣지 않는다", async () => {
    supa.setSession.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });
    const t = sealHandoff(tokens, challenge);
    const res = await sessionPost(postReq("/auth/app-session", { t, verifier }), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(supa.setSession).toHaveBeenCalledWith({
      access_token: "access-fake",
      refresh_token: "refresh-fake",
    });
    const text = await res.text();
    expect(JSON.parse(text).data).toEqual({ signedIn: true });
    expect(text).not.toContain("access-fake");
    expect(text).not.toContain("refresh-fake");
  });

  test("다른 verifier는 401이고 세션을 만들지 않는다", async () => {
    const t = sealHandoff(tokens, challenge);
    const res = await sessionPost(
      postReq("/auth/app-session", { t, verifier: "w".repeat(43) }),
      {},
    );
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
    expect(supa.setSession).not.toHaveBeenCalled();
  });

  test("변조한 덩어리는 401", async () => {
    const t = sealHandoff(tokens, challenge);
    const bad = t.slice(0, -2) + (t.endsWith("AA") ? "BB" : "AA");
    const res = await sessionPost(postReq("/auth/app-session", { t: bad, verifier }), {});
    expect(res.status).toBe(401);
    expect(supa.setSession).not.toHaveBeenCalled();
  });

  test("인증 서버가 토큰을 거절하면 401", async () => {
    supa.setSession.mockResolvedValue({ data: { user: null }, error: { message: "x" } });
    const t = sealHandoff(tokens, challenge);
    const res = await sessionPost(postReq("/auth/app-session", { t, verifier }), {});
    expect(res.status).toBe(401);
  });

  test("로그인 버튼을 켜지 않은 배포에서는 404", async () => {
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_LOGIN", "");
    const t = sealHandoff(tokens, challenge);
    const res = await sessionPost(postReq("/auth/app-session", { t, verifier }), {});
    expect(res.status).toBe(404);
    expect(supa.setSession).not.toHaveBeenCalled();
  });
});

describe("DEC-035 POST /auth/app-logout", () => {
  test("이 기기 세션만 끝내고 세션 쿠키를 지운다", async () => {
    supa.signOut.mockResolvedValue({ error: null });
    jar.list = [
      { name: "sb-abc-auth-token.0", value: "x" },
      { name: "hz_anon", value: "y" },
    ];
    const res = await logoutPost(postReq("/auth/app-logout", {}), {});
    expect(res.status).toBe(200);
    expect(supa.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(jar.deleted).toEqual(["sb-abc-auth-token.0"]);
    expect((await res.json()).data).toEqual({ signedIn: false });
  });
});

describe("DEC-035 GET /app-login/done", () => {
  const doneReq = (c: string) => new NextRequest(`https://hz.test/app-login/done?c=${c}`);

  test("세션이 있으면 잠긴 덩어리를 앱 주소로 넘기고 브라우저 쿠키는 지운다", async () => {
    supa.getUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
    supa.getSession.mockResolvedValue({
      data: { session: { access_token: "access-fake", refresh_token: "refresh-fake" } },
    });
    jar.list = [{ name: "sb-abc-auth-token", value: "x" }];
    const res = await doneGet(doneReq(challenge));
    expect(res.status).toBe(302);
    const loc = res.headers.get("location") ?? "";
    expect(loc.startsWith("hamzzi://auth?t=")).toBe(true);
    expect(loc).not.toContain("access-fake");
    expect(loc).not.toContain("refresh-fake");
    expect(jar.deleted).toEqual(["sb-abc-auth-token"]);
    // 넘긴 덩어리를 앱의 verifier로 풀 수 있다
    supa.setSession.mockResolvedValue({ data: { user: { id: "u-1" } }, error: null });
    const t = new URLSearchParams(loc.slice(loc.indexOf("?") + 1)).get("t");
    const ok = await sessionPost(postReq("/auth/app-session", { t, verifier }), {});
    expect(ok.status).toBe(200);
  });

  test("세션이 없으면 오류로 돌려보낸다", async () => {
    supa.getUser.mockResolvedValue({ data: { user: null } });
    supa.getSession.mockResolvedValue({ data: { session: null } });
    const res = await doneGet(doneReq(challenge));
    expect(res.headers.get("location")).toBe("hamzzi://auth?error=1");
  });

  test("challenge 형식이 틀리면 오류로 돌려보낸다", async () => {
    const res = await doneGet(doneReq("short"));
    expect(res.headers.get("location")).toBe("hamzzi://auth?error=1");
    expect(supa.getSession).not.toHaveBeenCalled();
  });
});
