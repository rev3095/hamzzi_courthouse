// /app-login?c=<challenge> — 앱(Capacitor)에서 연 바깥 브라우저가 Google 로그인을 시작하는 화면 (DEC-035 확장).
// Google은 앱 안 WebView 로그인을 막아서, 앱이 이 주소를 바깥 브라우저로 열고 로그인이 끝나면 hamzzi://auth로 돌아간다.
// useSearchParams는 cacheComponents 때문에 <Suspense> 안(AppLogin)에서만 쓴다.
import type { Metadata } from "next";
import { Suspense } from "react";
import { AppLogin } from "./AppLogin";

export const metadata: Metadata = {
  title: "앱 로그인 · 햄찌법원",
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <main className="bg-bg flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-[560px] space-y-4 px-4 py-10">
        <h1 className="font-display text-ink text-[28px] font-bold">앱 로그인</h1>
        <Suspense
          fallback={<p className="text-muted text-[14px]">로그인 화면을 준비하고 있어요…</p>}
        >
          <AppLogin />
        </Suspense>
      </div>
    </main>
  );
}
