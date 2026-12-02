"use client";
// 답변 모드 선택 (DEC-036): 질문창 아래 3단 슬라이더. 원형 손잡이를 끌거나 단계 이름을 눌러 고른다.
// 실제 조작은 보이지 않는 range 입력이 맡는다 — 키보드(←→)·터치·화면 낭독기가 그대로 동작한다.
// 설명 문구는 답변 방식의 사실만 적는다. 정확도·유불리를 약속하지 않는다 (절대 규칙 2).
// 화면에는 실제 모델 이름을 싣지 않는다 (2026-11-19 사용자 요청) — 모델은 lib/ai/models.ts TIERS에만 있다.
import { useId } from "react";
import {
  ANON_TIER_FALLBACK,
  LOGIN_ONLY_TIERS,
  LONG_QUESTION_CHARS,
  TIER_IDS,
  type TierId,
} from "@/lib/ai/models";
import { useTier, writeTier } from "@/lib/client/tier";
import { useQuota } from "../useQuota";

export const TIER_TEXT: Record<TierId, { name: string; hint: string }> = {
  light: { name: "Light", hint: "가장 빠른 모델" },
  pro: { name: "Pro", hint: "기본 · 빠르기와 깊이의 중간 모델" },
  max: { name: "Pro Max", hint: "답하기 전에 더 오래 생각하는 모델" },
};

/** 긴 질문 안내 (DEC-062·067): 이만큼 넘게 적으면 고른 모드와 상관없이 자세히 분석(DeepSearch)으로 답한다 */
export const LONG_QUESTION_NOTE = `${LONG_QUESTION_CHARS}자가 넘는 질문은 고른 모드와 상관없이 자세히 분석(DeepSearch)으로 답해요 · 일반 질문보다 시간이 더 걸려요`;

/** 로그인해야 쓰는 모드 안내 (DEC-078): 비로그인에게는 Pro Max를 잠가 보이고 서버도 Pro로 답한다 */
export const LOGIN_TIER_NOTE = "Pro Max는 로그인하면 쓸 수 있어요(로그인도 무료)";

/** locked = 지금 적은 질문이 길어 자세히 분석으로 답한다 — 슬라이더를 잠그고 그 사실을 알린다 */
export function TierSlider({ locked = false }: { locked?: boolean }) {
  const id = useId();
  const tier = useTier();
  const quota = useQuota();
  // 서버가 무료 모드(AI 답변 꺼짐)면 고를 것이 없다
  if (quota?.ai === false) return null;

  // 비로그인(관리자 모드 제외)은 로그인 전용 모드를 고를 수 없다 — 이 기기에 그 모드가 기억돼 있어도 Pro로 보이고 서버도 Pro로 답한다.
  // 남은 질문 수를 아직 못 읽었을 때는 잠그지 않는다(서버가 다시 거른다)
  const guest = quota?.anonymous === true && !quota.admin;
  const closed = (t: TierId) => guest && LOGIN_ONLY_TIERS.includes(t);
  const shown = closed(tier) ? ANON_TIER_FALLBACK : tier;
  const pick = (t: TierId) => writeTier(closed(t) ? ANON_TIER_FALLBACK : t);
  const index = TIER_IDS.indexOf(shown);
  const text = TIER_TEXT[shown];
  // 손잡이 중심이 트랙 양 끝 안쪽에 오도록 (손잡이 지름 24px)
  const left = `calc(12px + (100% - 24px) * ${index / (TIER_IDS.length - 1)})`;

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 pt-2 pb-1.5">
      <label htmlFor={id} className="text-muted text-[13px] font-semibold">
        답변 모드
      </label>
      <div className={`w-[168px] shrink-0 ${locked ? "opacity-40" : ""}`}>
        <div className="relative h-7">
          <input
            id={id}
            type="range"
            min={0}
            max={TIER_IDS.length - 1}
            step={1}
            value={index}
            disabled={locked}
            onChange={(e) => pick(TIER_IDS[Number(e.target.value)])}
            aria-valuetext={`${text.name} · ${text.hint}`}
            className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
          <div className="bg-line absolute top-1/2 right-3 left-3 h-1 -translate-y-1/2 rounded-full" />
          <div
            className="bg-gold absolute top-1/2 left-3 h-1 -translate-y-1/2 rounded-full transition-[width] duration-200"
            style={{ width: `calc((100% - 24px) * ${index / (TIER_IDS.length - 1)})` }}
          />
          {TIER_IDS.map((t, i) => (
            <span
              key={t}
              aria-hidden="true"
              className={`absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-white ${
                i <= index ? "border-gold" : "border-line"
              }`}
              style={{ left: `calc(12px + (100% - 24px) * ${i / (TIER_IDS.length - 1)})` }}
            />
          ))}
          <span
            aria-hidden="true"
            className="bg-ink peer-focus-visible:outline-gold absolute top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_var(--line),0_2px_6px_rgba(26,34,51,0.25)] transition-[left] duration-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2"
            style={{ left }}
          />
        </div>
        <div className="flex justify-between">
          {TIER_IDS.map((t) => (
            <button
              key={t}
              type="button"
              tabIndex={-1}
              disabled={locked || closed(t)}
              onClick={() => pick(t)}
              title={closed(t) ? LOGIN_TIER_NOTE : undefined}
              className={`min-h-8 px-0.5 text-[12px] ${
                t === shown ? "text-ink font-bold" : "text-muted"
              } ${closed(t) ? "opacity-50" : ""}`}
            >
              {TIER_TEXT[t].name}
            </button>
          ))}
        </div>
      </div>
      <p className="text-muted min-w-0 flex-1 text-[13px] leading-snug" aria-live="polite">
        {locked ? (
          <span className="text-ink font-semibold">{LONG_QUESTION_NOTE}</span>
        ) : (
          <>
            {text.hint} · 데모에서는 어느 모드든 무료예요
            {guest && <> · {LOGIN_TIER_NOTE}</>}
          </>
        )}
      </p>
    </div>
  );
}
