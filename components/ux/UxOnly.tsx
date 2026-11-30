"use client";
// 화면 방식(lib/client/ux.ts)에 맞는 쪽만 그린다. 서버 렌더·하이드레이션은 늘 '기존'이라
// 기존 쪽은 data-ux-only로 감싸 둔다 — 리뉴얼을 고른 사람에게는 첫 그림 전에 CSS가 숨긴다(app/globals.css).
import type { ReactNode } from "react";
import { useUxMode, type UxMode } from "@/lib/client/ux";

export function UxOnly({ mode, children }: { mode: UxMode; children: ReactNode }) {
  const current = useUxMode();
  if (current !== mode) return null;
  if (mode === "classic")
    return (
      <div data-ux-only="classic" className="contents">
        {children}
      </div>
    );
  return <>{children}</>;
}
