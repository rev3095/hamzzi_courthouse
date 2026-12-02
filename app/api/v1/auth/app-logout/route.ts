// POST /api/v1/auth/app-logout — 앱(Capacitor) 로그아웃 (DEC-035 확장). 이 기기의 세션만 끝내고 세션 쿠키를 지운다.
// scope "local": 같은 계정으로 로그인한 다른 기기·브라우저는 그대로 둔다.
import { cookies } from "next/headers";
import { ok } from "@/lib/api/respond";
import { withRoute } from "@/lib/api/route";
import { createUserClient } from "@/lib/supabase/server";

/** Supabase SSR 세션 쿠키 이름(조각 .0 .1 … 포함) */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

export const POST = withRoute(async (_req, _ctx, scope) => {
  try {
    await (await createUserClient()).auth.signOut({ scope: "local" });
  } catch {
    // 이미 끝난 세션이어도 아래에서 쿠키는 지운다
  }
  // 인증 서버가 잠깐 응답하지 않아 signOut이 쿠키를 남겨도 이 기기에서는 로그아웃되게 직접 지운다
  const store = await cookies();
  for (const { name } of store.getAll()) if (SESSION_COOKIE.test(name)) store.delete(name);
  const res = ok({ signedIn: false }, scope.requestId);
  res.headers.set("cache-control", "no-store");
  return res;
});
