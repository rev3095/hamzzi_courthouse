// 리뉴얼 화면 공통 모양 (베타). 글자는 크게, 누르는 곳은 넉넉하게 — 가독성·편의성 우선.
export const BTN_MAIN =
  "rounded-button bg-ink inline-flex min-h-[44px] items-center justify-center px-5 text-[15px] font-bold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
export const BTN =
  "rounded-button border-line text-ink hover:border-ink inline-flex min-h-[40px] items-center justify-center border bg-white px-3.5 text-[14px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
export const BTN_GHOST =
  "text-muted hover:text-ink inline-flex min-h-[40px] items-center px-2 text-[14px] font-semibold";
export const CARD = "rounded-panel border-line border bg-white p-5 sm:p-6";
export const H1 = "font-display text-ink text-[28px] leading-snug font-black sm:text-[34px]";
export const H2 = "font-display text-ink text-[20px] font-black";
export const LEAD = "text-muted mt-2 text-[16px] leading-relaxed";
export const STEP_TAG =
  "bg-honey text-label inline-flex items-center rounded-full px-2.5 py-0.5 text-[13px] font-bold";
export const tab = (on: boolean) =>
  `min-h-[40px] shrink-0 rounded-full border px-4 text-[15px] font-bold transition ${
    on ? "border-ink bg-ink text-white" : "border-line text-ink hover:border-ink bg-white"
  }`;
