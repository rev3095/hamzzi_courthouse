// POST /api/v1/auth/app-session — 앱(Capacitor) Google 로그인 마무리 (DEC-035 확장, docs/API.md).
// 본문 { t, verifier }: t는 /app-login/done이 앱 주소로 넘긴 잠긴 덩어리, verifier는 앱이 로그인 시작 때 만든 무작위 값.
// 덩어리를 풀고(만료 120초, sha256(verifier) === challenge) 그 토큰으로 이 응답에 Supabase 세션 쿠키를 심는다.
// 토큰은 응답 본문에 싣지 않는다 — 앱의 기기 쿠키 저장소(CapacitorCookies)에만 남는다.
// DB에 "사용함"을 남기지 않는 한 번 쓰는 덩어리다. 120초 안에 같은 덩어리를 다시 쓸 수는 있지만 verifier가 있어야 하므로
// 앱 자신만 할 수 있다(주소만 새어서는 쓸 수 없다). 본문·토큰은 로그에 남기지 않는다(F-007).
import { ApiError } from "@/lib/api/errors";
import { ok } from "@/lib/api/respond";
import { readJson, withRoute } from "@/lib/api/route";
import { openHandoff } from "@/lib/auth/app-handoff";
import { createUserClient } from "@/lib/supabase/server";

export const POST = withRoute(async (req, _ctx, scope) => {
  // /auth/callback과 같이, 로그인 버튼을 켜지 않은 배포에서는 세션을 만들지 않는다
  if (process.env.NEXT_PUBLIC_GOOGLE_LOGIN !== "1") {
    throw new ApiError("NOT_FOUND", { reason: "login_disabled" });
  }
  const body = await readJson<{ t?: unknown; verifier?: unknown }>(req);
  const tokens = openHandoff(body?.t, body?.verifier);
  if (!tokens) throw new ApiError("UNAUTHENTICATED");
  const { data, error } = await (
    await createUserClient()
  ).auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
  if (error || !data.user) throw new ApiError("UNAUTHENTICATED");
  scope.setUser(data.user.id);
  const res = ok({ signedIn: true }, scope.requestId);
  res.headers.set("cache-control", "no-store");
  return res;
});
