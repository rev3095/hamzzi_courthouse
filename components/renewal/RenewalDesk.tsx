"use client";
// 리뉴얼 화면의 작업대 (2026-12-03 사용자 결정): 화면의 대부분이 문서다 — 한글·워드처럼.
// 원고 쪽은 곧바로 문서 편집기, 피고 쪽은 받은 서류(쟁점 표시)가 주 화면이고, 요약·시간축·쟁점·대응은 옆 칸(RenewalBoard)에 둔다.
// 문서 단계는 작은 줄(마일스톤)로만 보인다 — 고르는 곳일 뿐 주 화면이 아니다.
import { Fragment, useState, type ComponentProps } from "react";
import { currentStep, docSteps, type StepState } from "@/lib/renewal/flow";
import type { DocMark } from "@/lib/renewal/marks";
import { DocEditor } from "./DocEditor";
import { ReceivedDoc } from "./ReceivedDoc";
import { RenewalBoard } from "./RenewalBoard";

type BoardProps = ComponentProps<typeof RenewalBoard>;

export function RenewalDesk({
  stepState,
  onStepState,
  marks,
  ...board
}: Omit<BoardProps, "onWrite"> & {
  stepState: Record<string, StepState>;
  onStepState: (id: string, s: StepState) => void;
  marks: readonly DocMark[];
}) {
  const { setup, data, plan, sample } = board;
  const steps = docSteps(setup);
  const defendant = setup.side === "defendant";
  const [stepId, setStepId] = useState(() => currentStep(steps, stepState) ?? steps[0].id);
  const [view, setView] = useState<"received" | "write">(defendant ? "received" : "write");
  // 편집기는 한 번 열면 그대로 둔다 — 받은 서류와 오가도 쓰던 글이 남게
  const [opened, setOpened] = useState(!defendant);
  const step = steps.find((s) => s.id === stepId) ?? steps[0];
  const state = stepState[step.id] ?? "todo";
  const write = (id = step.id) => {
    setStepId(id);
    setOpened(true);
    setView("write");
  };
  const shownPlan = sample || data.issues.some((i) => i.byAi) ? plan : null;

  return (
    <div>
      <nav
        aria-label="문서 단계"
        className="text-muted flex items-center gap-1 overflow-x-auto pb-1 text-[12px]"
      >
        <span className="shrink-0">문서 단계</span>
        {steps.map((s, i) => {
          const st = stepState[s.id] ?? "todo";
          const active = s.id === step.id && view === "write";
          return (
            <Fragment key={s.id}>
              <span aria-hidden="true" className={`bg-line h-px shrink-0 ${i ? "w-5" : "w-2"}`} />
              <button
                type="button"
                aria-current={active ? "step" : undefined}
                onClick={() => write(s.id)}
                className="hover:text-ink flex shrink-0 items-center gap-1 rounded px-1 py-1"
              >
                <span
                  aria-hidden="true"
                  className={`size-2 rounded-full ${
                    st === "done"
                      ? "bg-[var(--color-success-text,#2f6b3a)]"
                      : active
                        ? "bg-ink"
                        : st === "skipped"
                          ? "bg-line"
                          : "border-muted border"
                  }`}
                />
                <span className={active ? "text-ink font-bold" : ""}>
                  {s.label}
                  {st === "done" ? " · 내보냄" : st === "skipped" ? " · 건너뜀" : ""}
                </span>
              </button>
            </Fragment>
          );
        })}
        {view === "write" && (
          <button
            type="button"
            className="hover:text-ink ml-2 shrink-0 underline underline-offset-2"
            onClick={() => onStepState(step.id, state === "todo" ? "skipped" : "todo")}
          >
            {state === "todo" ? "이 단계 건너뛰기" : "되돌리기"}
          </button>
        )}
      </nav>

      <div className="mt-2 grid gap-4 lg:grid-cols-[minmax(0,68fr)_minmax(0,32fr)]">
        <div className="min-w-0">
          {defendant && (
            <div
              role="tablist"
              aria-label="문서 칸"
              className="mb-2 inline-flex rounded-full bg-white p-0.5 shadow-[inset_0_0_0_1px_var(--line)]"
            >
              {(
                [
                  ["received", "받은 서류·자료"],
                  ["write", "답변 문서 쓰기"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={view === v}
                  onClick={() => (v === "write" ? write() : setView("received"))}
                  className={`min-h-[36px] rounded-full px-4 text-[14px] font-bold ${
                    view === v ? "bg-ink text-white" : "text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {defendant && view === "received" && (
            <ReceivedDoc data={data} plan={shownPlan} marks={marks} sample={sample} />
          )}
          {opened && (
            <div className={view === "write" ? "" : "hidden"}>
              <DocEditor
                key={step.id}
                embedded
                step={step}
                matter={data}
                onClose={() => setView(defendant ? "received" : "write")}
                onExported={() => onStepState(step.id, "done")}
              />
            </div>
          )}
        </div>
        <aside className="min-w-0" aria-label="사건 정리">
          <RenewalBoard {...board} onWrite={() => write()} />
        </aside>
      </div>
    </div>
  );
}
