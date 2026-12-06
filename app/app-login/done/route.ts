// GET /app-login/done?c=<challenge> — 앱 로그인(DEC-035 확장)의 바깥 브라우저 쪽 마지막 단계.
// /auth/callback이 이 브라우저에 세션 쿠키를 만든 뒤 여기로 보낸다. 세션 토큰을 잠근 덩어리로 바꿔 앱 주소(hamzzi://auth)로 넘기고,
// 이 브라우저의 로그인 쿠키는 지운다 — 같은 세션을 브라우저와 앱이 함께 쓰면 한쪽이 토큰을 갱신할 때 다른 쪽이 풀릴 수 있어서다.
// 토큰·덩어리·이메일은 로그에 남기지 않는다(F-007).
import { cookies } from "next/headers";
import { type NextRequest } from "next/server";
import { isChallenge, sealHandoff } from "@/lib/auth/app-handoff";
import { createUserClient } from "@/lib/supabase/server";

const APP_RETURN = "hamzzi://auth";
/** Supabase SSR 세션 쿠키 이름(조각 .0 .1 … 포함) */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

const toApp = (query: string) =>
  new Response(null, {
    status: 302,
    headers: { location: `${APP_RETURN}?${query}`, "cache-control": "no-store" },
  });

export async function GET(req: NextRequest) {
  const challenge = req.nextUrl.searchParams.get("c");
  if (process.env.NEXT_PUBLIC_GOOGLE_LOGIN !== "1" || !isChallenge(challenge)) {
    return toApp("error=1");
  }
  try {
    const supa = await createUserClient();
    // getUser로 인증 서버에서 세션을 확인한 뒤, 쿠키에 든 토큰(getSession)을 꺼낸다
    const { data: userData } = await supa.auth.getUser();
    const { data } = await supa.auth.getSession();
    const session = data.session;
    if (!userData.user || !session?.access_token || !session.refresh_token) return toApp("error=1");
    const t = sealHandoff(
      { accessToken: session.access_token, refreshToken: session.refresh_token },
      challenge,
    );
    // 세션을 끝내지 않고(signOut은 앱이 받을 세션까지 끊는다) 이 브라우저의 쿠키만 지운다
    const store = await cookies();
    for (const { name } of store.getAll()) if (SESSION_COOKIE.test(name)) store.delete(name);
    return toApp(`t=${t}`);
  } catch {
    return toApp("error=1");
  }
}
