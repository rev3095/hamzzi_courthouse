// 앱 Google 로그인 (DEC-035 확장). Google은 앱 안 WebView 로그인을 막아서 바깥 브라우저(Custom Tab·SFSafariViewController)로 로그인한다.
// 흐름: 무작위 verifier → challenge = base64url(SHA-256(verifier)) → 브라우저로 ${WEB_URL}/app-login?c=challenge
//   → Google → /auth/callback → /app-login/done → hamzzi://auth?t=<잠긴 덩어리> 로 앱에 돌아옴
//   → POST /auth/app-session { t, verifier } → 서버가 이 응답에 세션 쿠키를 심는다(기기 쿠키 저장소, CapacitorCookies).
// verifier는 메모리에만 두고 저장하지 않는다. 토큰은 앱 코드가 만지지 않는다(쿠키로만 오간다).
// 로그인 여부는 서버의 GET /me/quota(anonymous === false)만 본다 — 웹(lib/client/api.ts isSignedIn)과 같은 기준.
import { Capacitor, type PluginListenerHandle } from "@capacitor/core";
import { WEB_URL } from "@/lib/reader/source";
import { getQuota, post } from "./api";

const RETURN_PREFIX = "hamzzi://auth";
/** 브라우저가 닫힌 뒤 앱 주소가 늦게 도착할 수 있어 잠깐 더 기다린다 */
const CLOSE_GRACE_MS = 1500;
/** 로그인 화면에서 너무 오래 머물면 포기한다 (서버 덩어리 만료와 별개) */
const LOGIN_TIMEOUT_MS = 10 * 60_000;

// ── 구독 ─────────────────────────────────────────────────────
const listeners = new Set<(signedIn: boolean) => void>();

/** 로그인·로그아웃이 끝날 때마다 불린다. 돌려받은 함수로 구독을 끊는다 */
export function onLoginChange(cb: (signedIn: boolean) => void): () => void {
  listeners.add(cb);
  return () => void listeners.delete(cb);
}

const emit = (signedIn: boolean) => {
  for (const cb of listeners) cb(signedIn);
};

/** 서버 기준 로그인 여부. 서버에 닿지 않으면 null */
export async function isSignedIn(): Promise<boolean | null> {
  const r = await getQuota();
  return r.ok ? r.data.anonymous === false : null;
}

// ── PKCE 비슷한 짝 만들기 ──────────────────────────────────────
const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function makePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

/** hamzzi://auth?t=… 에서 덩어리를 꺼낸다. 오류·다른 주소면 null */
function blobFrom(url: string): string | null {
  if (!url.startsWith(RETURN_PREFIX)) return null;
  const q = url.indexOf("?");
  if (q < 0) return null;
  const params = new URLSearchParams(url.slice(q + 1));
  if (params.get("error")) return null;
  return params.get("t");
}

// ── 로그인 ────────────────────────────────────────────────────
let pending: Promise<boolean> | null = null;

/**
 * Google 로그인을 시작한다. 로그인되면 true, 취소·실패·미리보기면 false.
 * 브라우저 미리보기(Capacitor 없음)에서는 웹 마이페이지(로그인 버튼)를 새 창으로 열고 false를 돌려준다.
 * 이미 진행 중이면 같은 결과를 기다린다.
 */
export function startLogin(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    window.open(`${WEB_URL}/me`, "_blank", "noopener");
    return Promise.resolve(false);
  }
  pending ??= runLogin().finally(() => {
    pending = null;
  });
  return pending;
}

async function runLogin(): Promise<boolean> {
  const [{ App }, { Browser }] = await Promise.all([
    import("@capacitor/app"),
    import("@capacitor/browser"),
  ]);
  const { verifier, challenge } = await makePair();
  const handles: PluginListenerHandle[] = [];

  const blob = await new Promise<string | null>((resolve) => {
    let done = false;
    const finish = (v: string | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), LOGIN_TIMEOUT_MS);
    void (async () => {
      handles.push(
        await App.addListener("appUrlOpen", ({ url }) => {
          if (url.startsWith(RETURN_PREFIX)) finish(blobFrom(url));
        }),
        // 사용자가 브라우저를 닫음 → 앱 주소가 곧 오지 않으면 취소로 본다
        await Browser.addListener("browserFinished", () => {
          setTimeout(() => finish(null), CLOSE_GRACE_MS);
        }),
      );
      try {
        await Browser.open({ url: `${WEB_URL}/app-login?c=${challenge}` });
      } catch {
        finish(null);
      }
    })();
  });

  for (const h of handles) void h.remove();
  try {
    await Browser.close();
  } catch {
    // 이미 닫혔으면 그대로
  }
  if (!blob) return false;

  const r = await post<{ signedIn: boolean }>("/auth/app-session", { t: blob, verifier });
  if (!r.ok) return false;
  const signedIn = (await isSignedIn()) === true;
  if (signedIn) emit(true);
  return signedIn;
}

// ── 로그아웃 ──────────────────────────────────────────────────
/** 이 기기의 로그인을 끝낸다. 서버에 닿으면 true */
export async function logout(): Promise<boolean> {
  const r = await post<{ signedIn: false }>("/auth/app-logout");
  if (r.ok) emit(false);
  return r.ok;
}
