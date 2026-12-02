"use client";
// 리뉴얼 화면의 사건 정리판 (2026-12-03 사용자 결정): 읽고 정리한 내용을 탭으로 나눠 한눈에 본다 — 기존 사건 탭의 간결판.
// 한눈에 · 시간축(동그라미 그림) · 인물·관계 · 자료 · 쟁점·대응 · 문서. 자료는 사건 자료(MatterData) 그대로다.
// 정리 도구다: 승패·유불리·책임 크기 같은 판정 항목은 만들지 않는다 (절대 규칙 2). AI가 만든 칸에는 AI_NOTICE를 붙인다.
import { SAMPLE_NOTICE } from "@/lib/renewal/sample";
import { useMemo, useState } from "react";
import type { DeepPlan } from "@/lib/ai/deep-policy";
import { AI_NOTICE } from "@/lib/api/respond";
import {
  MATTER_KIND_LABEL,
  MATTER_LIMITS,
  newId,
  sortFacts,
  type MatterData,
  type MatterSide,
} from "@/lib/matters/model";
import {
  currentStep,
  docSteps,
  sideName,
  trackName,
  type DocStep,
  type Side,
  type StepState,
  type Track,
} from "@/lib/renewal/flow";
import { DocEditor } from "./DocEditor";
import { TimelineChart } from "./TimelineChart";
import { BTN, BTN_MAIN, CARD, H2, STEP_TAG, tab } from "./ui";

export type BoardTab = "overview" | "timeline" | "people" | "files" | "issues" | "docs";
const TABS: { id: BoardTab; label: string }[] = [
  { id: "overview", label: "한눈에" },
  { id: "timeline", label: "시간축" },
  { id: "people", label: "인물·관계" },
  { id: "files", label: "자료" },
  { id: "issues", label: "쟁점·대응" },
  { id: "docs", label: "문서 작성" },
];

const input =
  "rounded-button border-line text-ink focus:border-gold w-full border bg-white px-3 py-2 text-[15px] leading-relaxed outline-none";

const seatLabel = (side: MatterSide, mine: MatterSide | null) =>
  side === "other" ? "그 밖" : mine === null ? "당사자" : side === mine ? "내 쪽" : "상대 쪽";
const seatClass = (side: MatterSide, mine: MatterSide | null) =>
  side === "other" ? "border-sage" : mine !== null && side === mine ? "border-ink" : "border-gold";

export function RenewalBoard({
  setup,
  data,
  plan: planIn,
  unknowns: unknownsIn,
  sample,
  stepState,
  done,
  issuesBusy,
  issuesError,
  onData,
  onStepState,
  onDone,
  onOrganizeIssues,
  initialTab,
}: {
  setup: { tracks: Track[]; side: Side };
  data: MatterData;
  plan: DeepPlan | null;
  /** 자료에 적히지 않아 확인이 필요한 사실 */
  unknowns: string[];
  /** 가상 예시 (고쳐도 저장하지 않고 AI를 부르지 않는다) */
  sample: boolean;
  stepState: Record<string, StepState>;
  /** '정리함'으로 표시한 쟁점 id */
  done: string[];
  issuesBusy: boolean;
  issuesError: string | null;
  onData: (next: MatterData) => void;
  onStepState: (id: string, s: StepState) => void;
  onDone: (id: string, on: boolean) => void;
  onOrganizeIssues: () => void;
  initialTab: BoardTab;
}) {
  const [at, setAt] = useState<BoardTab>(initialTab);
  const [editFacts, setEditFacts] = useState(false);
  const [agree, setAgree] = useState(false);
  const [editing, setEditing] = useState<DocStep | null>(null);
  const mine: MatterSide | null = data.mySide === "unknown" ? null : data.mySide;
  const facts = useMemo(() => sortFacts([...data.facts]), [data.facts]);
  const steps = docSteps(setup);
  const now = currentStep(steps, stepState);
  // 사연·읽은 서류가 아닌, 따로 붙인 증거 자료에서 나온 일에 테두리를 준다 (첫 서류 = 읽은 묶음)
  const evidenceDocIds = useMemo(
    () => new Set(data.docs.filter((d) => d.pages > 0).map((d) => d.id)),
    [data.docs],
  );
  const nameOf = (id: string) => data.parties.find((p) => p.id === id)?.name ?? "";
  const aiIssues = data.issues.some((i) => i.byAi);
  // 사건 정리판은 AI 쟁점과 함께 받은 것이라, AI 쟁점이 남아 있을 때만 그린다 (쟁점 번호가 어긋나지 않게).
  // 가상 예시의 정리판은 쟁점과 함께 직접 쓴 것이라 그대로 보인다
  const plan = aiIssues || sample ? planIn : null;
  const unknowns = aiIssues ? unknownsIn : [];
  // 읽어서 정리한 사실관계·인물·자료 요지는 AI가 만든 것이다 (절대 규칙 6)
  const aiRead = !sample && data.docs.length > 0;
  const rebuttalsOf = (n: number) => (plan?.rebuttals ?? []).filter((r) => r.issue === n);
  const doneCount = data.issues.filter((i) => done.includes(i.id)).length;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={STEP_TAG}>
          {trackName(setup.tracks)} · {sideName(setup.side, setup.tracks)}
        </span>
        {sample && <span className={STEP_TAG}>가상 예시</span>}
        {aiRead && <span className="text-muted text-[13px]">{AI_NOTICE}</span>}
      </div>
      <nav aria-label="사건 정리 탭" className="mt-4 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={at === t.id ? "page" : undefined}
            onClick={() => setAt(t.id)}
            className={tab(at === t.id)}
          >
            {t.label}
            {t.id === "issues" && data.issues.length > 0 ? ` ${data.issues.length}` : ""}
            {t.id === "timeline" && facts.length > 0 ? ` ${facts.length}` : ""}
          </button>
        ))}
      </nav>

      <div className="mt-5">
        {at === "overview" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <section className={`${CARD} sm:col-span-2`}>
              <h2 className={H2}>사건 한 줄</h2>
              <textarea
                value={data.summary}
                maxLength={MATTER_LIMITS.line}
                onChange={(e) => onData({ ...data, summary: e.target.value })}
                placeholder="이 사건을 한 줄로 적어 두면 문서를 쓸 때 편해요"
                rows={2}
                className={`${input} mt-3`}
              />
              <ul className="text-ink mt-4 grid grid-cols-2 gap-3 text-[15px] sm:grid-cols-4">
                {[
                  ["있었던 일", facts.length, "timeline"],
                  ["인물·기관", data.parties.length, "people"],
                  ["자료", data.docs.length, "files"],
                  ["쟁점", data.issues.length, "issues"],
                ].map(([label, n, to]) => (
                  <li key={label as string}>
                    <button
                      type="button"
                      onClick={() => setAt(to as BoardTab)}
                      className="rounded-card border-line hover:border-ink w-full border bg-white px-3 py-3 text-left"
                    >
                      <span className="font-display block text-[26px] leading-none font-black">
                        {n}
                      </span>
                      <span className="text-muted mt-1 block text-[14px]">{label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className={CARD}>
              <h2 className={H2}>요구·청구</h2>
              {data.demands.length === 0 ? (
                <p className="text-muted mt-2 text-[15px]">자료에서 찾은 요구가 아직 없어요.</p>
              ) : (
                <ul className="text-ink mt-3 list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed">
                  {data.demands.map((d) => (
                    <li key={d.id}>
                      {d.what}
                      {d.due ? <span className="text-muted"> · {d.due}</span> : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={CARD}>
              <h2 className={H2}>다음에 할 일</h2>
              <p className="text-ink mt-2 text-[15px] leading-relaxed">
                {setup.side === "plaintiff"
                  ? "시간축에서 사실관계가 맞는지 확인한 뒤 문서를 작성해요."
                  : "쟁점을 하나씩 살펴보고 답변 문서를 작성해요."}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className={BTN}
                  onClick={() => setAt(setup.side === "plaintiff" ? "timeline" : "issues")}
                >
                  {setup.side === "plaintiff" ? "시간축 보기" : "쟁점 보기"}
                </button>
                <button type="button" className={BTN_MAIN} onClick={() => setAt("docs")}>
                  문서 작성하기
                </button>
              </div>
            </section>
          </div>
        )}

        {at === "timeline" && (
          <div>
            <TimelineChart
              facts={facts}
              parties={data.parties}
              mySide={data.mySide}
              evidenceDocIds={evidenceDocIds}
            />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={BTN} onClick={() => setEditFacts((v) => !v)}>
                {editFacts ? "고치기 닫기" : "사실 고치기·더하기"}
              </button>
              <span className="text-muted text-[13px]">
                날짜를 &lsquo;2026-03-05&rsquo;처럼 적으면 시간순으로 놓여요.
              </span>
            </div>
            {editFacts && (
              <ul className="mt-3 space-y-2">
                {facts.map((f) => (
                  <li key={f.id} className="flex flex-col gap-2 sm:flex-row">
                    <input
                      value={f.when}
                      maxLength={MATTER_LIMITS.short}
                      aria-label="언제"
                      placeholder="언제"
                      onChange={(e) =>
                        onData({
                          ...data,
                          facts: data.facts.map((x) =>
                            x.id === f.id ? { ...x, when: e.target.value } : x,
                          ),
                        })
                      }
                      className={`${input} sm:w-[170px]`}
                    />
                    <input
                      value={f.what}
                      maxLength={MATTER_LIMITS.line}
                      aria-label="무슨 일"
                      placeholder="무슨 일이 있었나요"
                      onChange={(e) =>
                        onData({
                          ...data,
                          facts: data.facts.map((x) =>
                            x.id === f.id ? { ...x, what: e.target.value } : x,
                          ),
                        })
                      }
                      className={input}
                    />
                    <button
                      type="button"
                      className={BTN}
                      onClick={() =>
                        onData({ ...data, facts: data.facts.filter((x) => x.id !== f.id) })
                      }
                    >
                      지우기
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    className={BTN}
                    disabled={data.facts.length >= MATTER_LIMITS.facts}
                    onClick={() =>
                      onData({
                        ...data,
                        facts: [...data.facts, { id: newId(), when: "", what: "", docId: null }],
                      })
                    }
                  >
                    + 일 더하기
                  </button>
                </li>
              </ul>
            )}
          </div>
        )}

        {at === "people" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <section className={CARD}>
              <h2 className={H2}>인물·기관</h2>
              {data.parties.length === 0 ? (
                <p className="text-muted mt-2 text-[15px]">자료에서 찾은 인물이 아직 없어요.</p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {data.parties.map((p) => (
                    <li
                      key={p.id}
                      className={`rounded-card border-l-4 bg-white py-2 pr-3 pl-3 shadow-[inset_0_0_0_1px_var(--line)] ${seatClass(p.side, mine)}`}
                    >
                      <p className="text-ink text-[16px] font-bold">{p.name}</p>
                      <p className="text-muted text-[14px]">
                        {seatLabel(p.side, mine)} · {p.role || MATTER_KIND_LABEL[p.kind]}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={CARD}>
              <h2 className={H2}>관계</h2>
              {data.relations.length === 0 ? (
                <p className="text-muted mt-2 text-[15px]">정리된 관계가 아직 없어요.</p>
              ) : (
                <ul className="text-ink mt-3 space-y-2 text-[15px]">
                  {data.relations.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center gap-2">
                      <strong>{nameOf(r.from)}</strong>
                      <span className="bg-soft text-muted rounded-full px-2.5 py-0.5 text-[13px]">
                        {r.label} →
                      </span>
                      <strong>{nameOf(r.to)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {at === "files" && (
          <section className={CARD}>
            <h2 className={H2}>자료</h2>
            <p className="text-muted mt-1 text-[14px] leading-relaxed">
              사진·파일 원본은 저장하지 않아요. 읽어서 정리한 내용만 남아요.
            </p>
            {data.docs.length === 0 ? (
              <p className="text-muted mt-3 text-[15px]">올린 자료가 없어요.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[var(--line)]">
                {data.docs.map((d, i) => (
                  <li key={d.id} className="flex gap-3 py-3">
                    <span className="bg-cream text-ink flex size-8 shrink-0 items-center justify-center rounded-full text-[14px] font-bold">
                      {i + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="text-ink text-[16px] font-bold">{d.title || d.type}</p>
                      <p className="text-muted text-[14px]">
                        {[d.type, d.date].filter(Boolean).join(" · ")}
                      </p>
                      {d.gist && (
                        <p className="text-ink mt-1 text-[15px] leading-relaxed">{d.gist}</p>
                      )}
                      {sample && d.body && (
                        <details className="mt-2">
                          <summary className="text-label cursor-pointer text-[14px] font-bold">
                            가상 서류 보기
                          </summary>
                          <p className="border-line bg-cream text-ink mt-2 rounded-[6px] border px-3 py-2 text-[14px] leading-relaxed whitespace-pre-wrap">
                            <span className="text-muted block text-[12px] font-bold">
                              {SAMPLE_NOTICE}
                            </span>
                            {d.body}
                          </p>
                        </details>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {at === "issues" && (
          <div className="space-y-4">
            {data.issues.length === 0 ? (
              <section className={CARD}>
                <h2 className={H2}>쟁점·대응</h2>
                <p className="text-ink mt-2 text-[15px] leading-relaxed">
                  정리된 사실관계로 살펴볼 쟁점, 각 당사자의 입장, 상대방이 내세울 수 있는 말과 대응
                  방향을 정리해요.
                </p>
                {!sample && (
                  <label className="text-ink mt-3 flex items-start gap-2 text-[14px] leading-relaxed">
                    <input
                      type="checkbox"
                      checked={agree}
                      onChange={(e) => setAgree(e.target.checked)}
                      className="mt-0.5 size-5 shrink-0 accent-[var(--ink)]"
                    />
                    이름·연락처를 가린 사건 글을 AI와 법제처 검색으로 보내는 데 동의합니다 (민감한
                    내용이 섞여 있을 수 있어요)
                  </label>
                )}
                {sample && (
                  <p className="text-muted mt-3 text-[14px]">예시에서는 AI를 부르지 않아요.</p>
                )}
                <button
                  type="button"
                  className={`${BTN_MAIN} mt-4`}
                  disabled={sample || issuesBusy || facts.length === 0 || !agree}
                  onClick={onOrganizeIssues}
                >
                  {issuesBusy ? "정리하는 중…" : "쟁점 정리하기"}
                </button>
              </section>
            ) : (
              <>
                <p className="text-muted text-[14px]">
                  {!sample ? `${AI_NOTICE} · ` : ""}
                  쟁점 {data.issues.length}개 가운데 {doneCount}개를 정리했어요. 하나씩 살펴보고
                  &lsquo;정리함&rsquo;으로 표시해요.
                </p>
                {plan && plan.sides.length > 0 && (
                  <section className={CARD}>
                    <h2 className={H2}>지금 놓인 상황</h2>
                    <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                      {plan.sides.map((s) => (
                        <li key={s.party} className="rounded-card border-line border bg-white p-3">
                          <p className="text-ink text-[16px] font-bold">{s.party}</p>
                          {s.stance && (
                            <p className="text-ink mt-1 text-[15px] leading-relaxed">{s.stance}</p>
                          )}
                          {s.actions.length > 0 && (
                            <ul className="text-muted mt-2 list-disc space-y-1 pl-5 text-[14px] leading-relaxed">
                              {s.actions.map((a) => (
                                <li key={a}>{a}</li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {data.issues.map((issue, i) => {
                  const isDone = done.includes(issue.id);
                  const rebuttals = rebuttalsOf(i + 1);
                  return (
                    <section key={issue.id} className={`${CARD} ${isDone ? "opacity-70" : ""}`}>
                      <div className="flex items-start gap-3">
                        <span
                          className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[15px] font-black ${
                            isDone ? "bg-success-bg text-success-text" : "bg-ink text-white"
                          }`}
                        >
                          {isDone ? "✓" : i + 1}
                        </span>
                        <h3 className="text-ink flex-1 text-[17px] leading-snug font-bold">
                          {issue.title}
                        </h3>
                        <label className="text-ink flex shrink-0 items-center gap-1.5 text-[14px] font-semibold">
                          <input
                            type="checkbox"
                            checked={isDone}
                            onChange={(e) => onDone(issue.id, e.target.checked)}
                            className="size-5 accent-[var(--ink)]"
                          />
                          정리함
                        </label>
                      </div>
                      {issue.points.length > 0 && (
                        <ul className="mt-3 space-y-2">
                          {issue.points.map((p) => (
                            <li
                              key={p.text}
                              className="rounded-card bg-note border-note-line border p-3"
                            >
                              <p className="text-ink text-[15px] leading-relaxed">{p.text}</p>
                              <a
                                href={p.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-link mt-1 inline-block text-[13px] underline"
                              >
                                법제처 확인 · {p.label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                      {rebuttals.map((r) => (
                        <div
                          key={r.point}
                          className="mt-3 grid gap-2 text-[15px] leading-relaxed sm:grid-cols-2"
                        >
                          <div className="rounded-card border-gold-line bg-honey border p-3">
                            <p className="text-label text-[13px] font-bold">
                              {r.by} 쪽이 내세울 수 있는 말
                            </p>
                            <p className="text-ink mt-1">{r.point}</p>
                          </div>
                          <div className="rounded-card border-line border bg-white p-3">
                            <p className="text-muted text-[13px] font-bold">살펴볼 대응 방향</p>
                            <p className="text-ink mt-1">{r.reply}</p>
                          </div>
                        </div>
                      ))}
                      {issue.unknowns.length > 0 && (
                        <p className="text-muted mt-3 text-[14px] leading-relaxed">
                          확인이 필요한 사실: {issue.unknowns.join(" · ")}
                        </p>
                      )}
                      <textarea
                        value={issue.detail}
                        maxLength={MATTER_LIMITS.body}
                        rows={2}
                        aria-label="내 메모"
                        placeholder="이 쟁점에 대해 내가 말할 내용·모을 자료를 적어 두세요"
                        onChange={(e) =>
                          onData({
                            ...data,
                            issues: data.issues.map((x) =>
                              x.id === issue.id ? { ...x, detail: e.target.value } : x,
                            ),
                          })
                        }
                        className={`${input} mt-3`}
                      />
                    </section>
                  );
                })}
                {unknowns.length > 0 && (
                  <section className={CARD}>
                    <h2 className={H2}>더 확인할 사실</h2>
                    <ul className="text-ink mt-2 list-disc space-y-1 pl-5 text-[15px] leading-relaxed">
                      {unknowns.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </section>
                )}
                {plan && plan.prep.length > 0 && (
                  <section className={CARD}>
                    <h2 className={H2}>챙겨 둘 자료</h2>
                    <ul className="text-ink mt-2 space-y-1.5 text-[15px] leading-relaxed">
                      {plan.prep.map((p) => (
                        <li key={p.item}>
                          <strong>{p.item}</strong>
                          <span className="text-muted"> — {p.why}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <button type="button" className={BTN_MAIN} onClick={() => setAt("docs")}>
                  문서 작성으로 넘어가기
                </button>
              </>
            )}
            {issuesError && (
              <p role="alert" className="text-warn-text text-[14px]">
                {issuesError}
              </p>
            )}
          </div>
        )}

        {at === "docs" && (
          <section className={CARD}>
            <h2 className={H2}>문서 작성</h2>
            <p className="text-muted mt-1 text-[14px] leading-relaxed">
              {setup.side === "plaintiff"
                ? "내용증명부터 차례로 써요. 이미 보낸 문서가 있으면 건너뛰고 다음 문서로 넘어가요."
                : "받은 문서에 맞는 답변 문서를 골라 써요. 해당하지 않는 문서는 건너뛰어요."}
            </p>
            <ol className="mt-4 space-y-3">
              {steps.map((s, i) => {
                const st = stepState[s.id] ?? "todo";
                const isNow = s.id === now && st === "todo";
                return (
                  <li
                    key={s.id}
                    className={`rounded-card flex flex-col gap-3 border p-4 sm:flex-row sm:items-center ${
                      isNow ? "border-ink bg-white" : "border-line bg-soft"
                    }`}
                  >
                    <span
                      className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[15px] font-black ${
                        st === "done"
                          ? "bg-success-bg text-success-text"
                          : isNow
                            ? "bg-ink text-white"
                            : "bg-cream text-ink"
                      }`}
                    >
                      {st === "done" ? "✓" : i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-ink text-[17px] font-bold">
                        {s.label}
                        {st === "skipped" && (
                          <span className="text-muted ml-2 text-[13px] font-semibold">건너뜀</span>
                        )}
                        {st === "done" && (
                          <span className="text-success-text ml-2 text-[13px] font-semibold">
                            내보냄
                          </span>
                        )}
                      </p>
                      <p className="text-muted text-[14px] leading-relaxed">{s.note}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <button
                        type="button"
                        className={isNow ? BTN_MAIN : BTN}
                        onClick={() => setEditing(s)}
                      >
                        {st === "done" ? "다시 열기" : "작성하기"}
                      </button>
                      {st === "todo" ? (
                        <button
                          type="button"
                          className={BTN}
                          onClick={() => onStepState(s.id, "skipped")}
                        >
                          {setup.side === "plaintiff" ? "이미 보냈어요 · 건너뛰기" : "건너뛰기"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={BTN}
                          onClick={() => onStepState(s.id, "todo")}
                        >
                          되돌리기
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>

      {editing && (
        <DocEditor
          step={editing}
          matter={data}
          onClose={() => setEditing(null)}
          onExported={() => onStepState(editing.id, "done")}
        />
      )}
    </div>
  );
}
