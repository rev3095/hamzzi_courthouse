"use client";
// 앱 로그인 시작 (DEC-035 확장). 주소의 c(앱이 만든 challenge, base64url 43자)를 확인하고 Google 로그인으로 보낸다.
// 로그인 뒤 /auth/callback → /app-login/done?c=… 로 와서 앱으로 돌아간다. c는 토큰이 아니라 앱만 아는 값의 해시다.
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GOOGLE_LOGIN_ENABLED, signInWithGoogle } from "@/lib/client/login";

const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

export function AppLogin() {
  const c = useSearchParams().get("c");
  const valid = !!c && CHALLENGE_RE.test(c);
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!GOOGLE_LOGIN_ENABLED || !valid || started.current) return;
    started.current = true;
    void signInWithGoogle(`/app-login/done?c=${c}`).then((ok) => {
      if (!ok) setFailed(true);
    });
  }, [c, valid]);

  if (!GOOGLE_LOGIN_ENABLED) {
    return (
      <p className="text-muted text-[14px] leading-relaxed">
        Google 로그인은 아직 준비 중이에요. 앱으로 돌아가 로그인 없이 계속 쓰실 수 있어요.
      </p>
    );
  }
  if (!valid) {
    return (
      <p className="text-warn-text text-[14px] leading-relaxed">
        로그인 주소가 올바르지 않아요. 앱으로 돌아가 로그인 버튼을 다시 눌러 주세요.
      </p>
    );
  }
  if (failed) {
    return (
      <p className="text-warn-text text-[14px] leading-relaxed">
        Google 로그인을 시작하지 못했어요. 앱으로 돌아가 다시 시도해 주세요.
      </p>
    );
  }
  return (
    <p className="text-muted text-[14px] leading-relaxed">
      Google 로그인 화면으로 이동하고 있어요. 로그인이 끝나면 햄찌법원 앱으로 돌아가요.
    </p>
  );
}
