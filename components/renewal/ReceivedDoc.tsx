"use client";
// 받은 서류 보기 (2026-12-03 사용자 결정): 피고 쪽은 받은 서류가 주 화면이다 — 종이 모양으로 보이고,
// 표시한 구절에 포인터를 올리거나(마우스) 눌러(터치) 또는 포커스를 주면(키보드) 그 구절의 쟁점·예상되는 상대 주장·대응 방향을 바로 본다.
// 서류 원문은 저장하지 않으므로(사진·파일 원본 미저장) 원문 글은 가상 예시에만 있다. 실제 사건은 읽어서 정리한 내용을 종이로 보인다.
// 판정(승패·유불리)은 만들지 않는다 — 쟁점 제목과 정리판의 예상 반론·대응만 옮겨 보인다 (절대 규칙 2).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { DeepPlan } from "@/lib/ai/deep-policy";
import { AI_NOTICE } from "@/lib/api/respond";
import type { MatterData, MatterDocEntry } from "@/lib/matters/model";
import { splitByMarks, type DocMark } from "@/lib/renewal/marks";
import { SAMPLE_NOTICE } from "@/lib/renewal/sample";

const MARK =
  "bg-honey text-ink decoration-gold cursor-help rounded-[3px] px-0.5 text-left underline decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)]";

export function ReceivedDoc({
  data,
  plan,
  marks,
  sample,
}: {
  data: MatterData;
  /** 예상 반론·대응이 든 정리판 (없으면 쟁점 제목과 확인할 사실만 보인다) */
  plan: DeepPlan | null;
  /** 서류 원문의 구절 ↔ 쟁점 번호 (가상 예시) */
  marks: readonly DocMark[];
  sample: boolean;
}) {
  const first = marks.find((m) => data.docs.some((d) => d.id === m.docId))?.docId;
  const [docId, setDocId] = useState<string | null>(first ?? data.docs[0]?.id ?? null);
  const [open, setOpen] = useState<string | null>(null);
  // 설명 상자는 종이(article) 안에 한 개만 그린다 — 표시한 줄 바로 아래, 종이 너비 안에서 (넘쳐서 잘리지 않게)
  const [tip, setTip] = useState<{ key: string; n: number; top: number } | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const doc: MatterDocEntry | null = data.docs.find((d) => d.id === docId) ?? data.docs[0] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(null);
        setPinned(null);
        setTip(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const parts = useMemo(
    () =>
      doc?.body
        ? splitByMarks(
            doc.body,
            marks.filter((m) => m.docId === doc.id),
          )
        : [],
    [doc, marks],
  );

  const note = (n: number) => {
    const issue = data.issues[n - 1];
    if (!issue) return null;
    const rebuttals = (plan?.rebuttals ?? []).filter((r) => r.issue === n);
    return (
      <>
        <span className="text-label block text-[12px] font-bold">쟁점 {n}</span>
        <span className="text-ink mt-0.5 block text-[15px] leading-snug font-bold">
          {issue.title}
        </span>
        {rebuttals.map((r) => (
          <span key={r.point} className="mt-2 block">
            <span className="text-muted block text-[12px] font-bold">
              {r.by} 쪽이 내세울 수 있는 말
            </span>
            <span className="text-ink block text-[14px] leading-relaxed">{r.point}</span>
            <span className="text-muted mt-1.5 block text-[12px] font-bold">살펴볼 대응 방향</span>
            <span className="text-ink block text-[14px] leading-relaxed">{r.reply}</span>
          </span>
        ))}
        {issue.unknowns.length > 0 && (
          <span className="text-muted mt-2 block text-[13px] leading-relaxed">
            확인이 필요한 사실: {issue.unknowns.join(" · ")}
          </span>
        )}
        <span className="text-muted mt-2 block text-[11px]">
          {/* 예상 반론·대응은 AI 정리판에서 온 글이다 — 쟁점을 직접 적었어도 반론이 붙으면 AI 고지를 단다 (절대 규칙 6) */}
          {sample
            ? SAMPLE_NOTICE
            : issue.byAi || rebuttals.length > 0
              ? AI_NOTICE
              : "직접 적은 쟁점"}
        </span>
      </>
    );
  };

  /** 포인터·포커스·누르기 모두로 열리는 표시 */
  const show = (key: string, n: number, el: HTMLElement) => {
    const paper = el.closest("article");
    if (!paper) return;
    const top = el.getBoundingClientRect().bottom - paper.getBoundingClientRect().top + 6;
    setTip({ key, n, top });
    setOpen(key);
  };
  const mark = (key: string, n: number, label: ReactNode) => {
    const shown = open === key || pinned === key;
    return (
      <button
        key={key}
        type="button"
        className={MARK}
        aria-expanded={shown}
        aria-describedby={shown ? "doc-issue-note" : undefined}
        onMouseEnter={(e) => show(key, n, e.currentTarget)}
        onMouseLeave={() => setOpen((v) => (v === key ? null : v))}
        onFocus={(e) => show(key, n, e.currentTarget)}
        onBlur={() => setOpen((v) => (v === key ? null : v))}
        onClick={(e) => {
          show(key, n, e.currentTarget);
          setPinned((v) => (v === key ? null : key));
        }}
      >
        {label}
        <sup className="text-label ml-0.5 text-[11px] font-black">{n}</sup>
      </button>
    );
  };
  const tipShown = tip && (open === tip.key || pinned === tip.key) ? tip : null;

  if (!doc) {
    return (
      <div className="border-line rounded-[10px] border bg-white p-8">
        <p className="text-muted text-[15px]">올린 서류가 아직 없어요.</p>
      </div>
    );
  }

  const facts = data.facts.filter((f) => f.docId === doc.id);
  const demands = data.demands.filter((d) => d.docId === doc.id);

  return (
    <div className="border-line bg-bg flex min-h-[560px] flex-col overflow-hidden rounded-[10px] border">
      <header className="border-line flex flex-wrap items-center gap-2 border-b bg-white px-4 py-2.5">
        <h2 className="font-display text-ink mr-auto text-[17px] font-black">받은 서류와 자료</h2>
        {data.docs.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto" role="tablist" aria-label="서류 고르기">
            {data.docs.map((d, i) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={d.id === doc.id}
                onClick={() => {
                  setDocId(d.id);
                  setOpen(null);
                  setPinned(null);
                }}
                className={`shrink-0 rounded-full border px-3 py-1 text-[13px] font-semibold ${
                  d.id === doc.id
                    ? "border-ink bg-ink text-white"
                    : "border-line text-ink hover:border-ink bg-white"
                }`}
              >
                {i + 1}. {d.title || d.type}
              </button>
            ))}
          </div>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pt-5 pb-24">
        <div className="mx-auto max-w-[760px]">
          <p className="text-muted mb-2 text-[13px] leading-relaxed">
            {sample ? `${SAMPLE_NOTICE}. ` : `${AI_NOTICE} · `}
            {data.issues.length > 0
              ? "노란 표시에 포인터를 올리거나 눌러 보세요. 그 대목의 쟁점과 대응 방향이 바로 보여요."
              : "오른쪽 ‘쟁점·대응’에서 쟁점을 정리하면 이 서류 위에 표시돼요."}
          </p>
          <article className="border-line text-ink relative min-h-[520px] rounded-[6px] border bg-white px-5 py-8 text-[16px] leading-[1.9] shadow-sm sm:px-12 sm:py-12">
            <p className="text-muted text-[13px]">
              {[doc.type, doc.date].filter(Boolean).join(" · ")}
            </p>
            <h3 className="font-display mt-1 text-[22px] font-black">{doc.title || doc.type}</h3>
            {doc.body ? (
              <p className="mt-6 whitespace-pre-wrap">
                {parts.map((p, i) =>
                  p.issue === null ? p.text : mark(`${doc.id}-${i}`, p.issue, p.text),
                )}
              </p>
            ) : (
              <>
                <p className="text-muted mt-2 text-[13px]">
                  서류 원본은 저장하지 않아요. 읽어서 정리한 내용이에요.
                </p>
                {doc.gist && <p className="mt-5">{doc.gist}</p>}
                {demands.length > 0 && (
                  <>
                    <h4 className="mt-6 text-[15px] font-black">이 서류의 요구</h4>
                    <ul className="mt-1 list-disc pl-5">
                      {demands.map((d) => (
                        <li key={d.id}>
                          {d.what}
                          {d.due ? ` (${d.due})` : ""}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {facts.length > 0 && (
                  <>
                    <h4 className="mt-6 text-[15px] font-black">이 서류에 적힌 일</h4>
                    <ul className="mt-1 list-disc pl-5">
                      {facts.map((f) => (
                        <li key={f.id}>
                          {f.when ? `${f.when} ` : ""}
                          {f.what}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
            {!doc.body && data.issues.length > 0 && (
              <>
                <h4 className="mt-6 text-[15px] font-black">이 사건에서 살펴볼 쟁점</h4>
                <ul className="mt-1 space-y-1.5">
                  {data.issues.map((issue, i) => (
                    <li key={issue.id}>{mark(`issue-${issue.id}`, i + 1, issue.title)}</li>
                  ))}
                </ul>
              </>
            )}
            {tipShown && (
              <div
                id="doc-issue-note"
                role="tooltip"
                style={{ top: tipShown.top }}
                className="border-ink absolute right-5 left-5 z-20 max-w-[460px] rounded-[8px] border bg-white p-3 leading-normal shadow-lg sm:right-12 sm:left-12"
              >
                {note(tipShown.n)}
              </div>
            )}
          </article>
        </div>
      </div>
    </div>
  );
}
