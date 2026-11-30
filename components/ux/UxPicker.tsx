"use client";
// 화면 방식 고르기 (2026-11-30): 기존 | 리뉴얼(베타). 기본은 기존이고 이 브라우저에만 기억한다.
// 기능은 같고 화면 틀만 바뀐다 — 두 서비스를 한 화면에서 고르는 것이 아니다.
import { setUxMode, UX_LABEL, useUxMode, type UxMode } from "@/lib/client/ux";

const MODES: UxMode[] = ["classic", "renewal"];

export function UxPicker({ className = "" }: { className?: string }) {
  const mode = useUxMode();
  return (
    <div
      role="radiogroup"
      aria-label="화면 방식"
      data-testid="ux-picker"
      className={`border-line inline-flex items-center gap-1 rounded-full border bg-white p-1 text-[13px] ${className}`}
    >
      <span className="text-muted px-2">화면</span>
      {MODES.map((m) => {
        const on = mode === m;
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setUxMode(m)}
            className={`min-h-9 rounded-full px-3.5 font-semibold ${
              on ? "bg-ink text-white" : "text-ink hover:bg-cream"
            }`}
          >
            {UX_LABEL[m]}
            {m === "renewal" && (
              <span className={`ml-1 text-[10px] ${on ? "text-honey" : "text-gold"}`}>베타</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
