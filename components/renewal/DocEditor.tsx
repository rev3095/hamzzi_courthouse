"use client";
// 리뉴얼 화면의 문서 편집기 (2026-12-03 사용자 결정): 설문처럼 칸을 하나씩 묻지 않고 공식 서식을 문서째 불러와
// 종이 위에서 바로 고쳐 쓰고, 형식을 골라 곧바로 내보낸다 (한글·워드·PDF·파워포인트·텍스트).
// 문서 내용은 브라우저 메모리에만 있다 — 서버로 보내지 않고 저장하지 않는다 (lib/documents 규칙 그대로).
// 서식 문안은 공식 기관 서식의 채우기(lib/documents/fill)에서 온다. 여기서 모델을 부르지 않는다.
import { useEffect, useRef, useState } from "react";
import { AI_NOTICE } from "@/lib/api/respond";
import { buildFile, downloadFile, fetchFonts } from "@/lib/documents/export";
import {
  CHECK_NOTICE,
  DOCUMENT_NOTICE,
  DOCUMENT_SPECS,
  DRAFT_NOTICE,
  blocksToText,
} from "@/lib/documents/policy";
import type { Block } from "@/lib/documents/fill";
import type { MatterData } from "@/lib/matters/model";
import type { DocumentKind } from "@/lib/procedure/steps";
import {
  BLOCK_KIND_LABEL,
  ID_BLANK_NOTICE,
  RENEWAL_FORMATS,
  blankDoc,
  exportBlocks,
  insertAfter,
  loadTemplate,
  moveBlock,
  prefillOf,
  type EditorBlock,
  type EditorDoc,
  type RenewalFormat,
} from "@/lib/renewal/editor";
import type { DocStep } from "@/lib/renewal/flow";
import { BTN, BTN_GHOST, BTN_MAIN } from "./ui";

const KINDS: Block["kind"][] = ["title", "heading", "text", "center", "right", "blank"];

const paperClass: Record<Block["kind"], string> = {
  title: "text-center text-[22px] font-black tracking-[0.2em]",
  heading: "text-center text-[16px] font-bold",
  text: "text-[15px]",
  center: "text-center text-[15px]",
  right: "text-right text-[15px]",
  blank: "",
};

function Area({
  block,
  onChange,
  onFocus,
}: {
  block: EditorBlock;
  onChange: (text: string) => void;
  onFocus: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // 글 길이에 맞춰 높이를 늘린다 (종이처럼 보이게 스크롤 막대를 두지 않는다)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [block.text, block.kind]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={block.text}
      onChange={(e) => onChange(e.target.value)}
      onFocus={onFocus}
      aria-label={`${BLOCK_KIND_LABEL[block.kind]} 줄`}
      placeholder={block.kind === "text" ? "여기에 적어요" : BLOCK_KIND_LABEL[block.kind]}
      className={`text-ink placeholder:text-muted/50 focus:bg-honey/60 hover:bg-soft block w-full resize-none overflow-hidden rounded-[4px] bg-transparent px-1.5 py-1 leading-relaxed outline-none ${paperClass[block.kind]}`}
    />
  );
}

export function DocEditor({
  step,
  matter,
  onClose,
  onExported,
  embedded = false,
}: {
  step: DocStep;
  /** 미리 넣을 사실관계가 있는 사건 자료 (없으면 빈 서식) */
  matter: MatterData | null;
  onClose: () => void;
  onExported: () => void;
  /** 화면 안에 그대로 놓는다 (문서가 주 화면인 배치) — 닫기 버튼이 없고 화면을 덮지 않는다 */
  embedded?: boolean;
}) {
  const choices = step.alts ?? (step.kind ? [step.kind] : []);
  const [kind, setKind] = useState<DocumentKind | null>(step.kind);
  const load = (
    k: DocumentKind | null,
    usePrefill: boolean,
  ): EditorDoc & { prefilled: boolean; idBlankRemoved?: boolean } =>
    k
      ? loadTemplate(k, usePrefill && step.prefill !== false ? prefillOf(k, matter) : {})
      : { ...blankDoc(step.blankTitle ?? step.label), prefilled: false };
  const [doc, setDoc] = useState(() => load(step.kind, true));
  const [focus, setFocus] = useState<string | null>(null);
  const [busy, setBusy] = useState<RenewalFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [askReload, setAskReload] = useState<DocumentKind | null | "same">(null);

  const setBlocks = (fn: (b: EditorBlock[]) => EditorBlock[]) => {
    setDirty(true);
    setDoc((d) => ({ ...d, blocks: fn(d.blocks) }));
  };
  const reload = (k: DocumentKind | null, usePrefill = true) => {
    setKind(k);
    setDoc(load(k, usePrefill));
    setDirty(false);
    setFocus(null);
    setAskReload(null);
  };
  const requestReload = (k: DocumentKind | null | "same") => {
    if (dirty) setAskReload(k);
    else reload(k === "same" ? kind : k);
  };

  const spec = kind ? DOCUMENT_SPECS[kind] : null;
  const current = doc.blocks.find((b) => b.id === focus) ?? null;

  const exportAs = async (format: RenewalFormat) => {
    setBusy(format);
    setError(null);
    try {
      const blocks = exportBlocks(doc.blocks);
      const meta = { title: doc.title, basename: doc.basename };
      if (format === "txt") {
        downloadFile({
          data: new TextEncoder().encode(blocksToText(blocks)),
          mime: "text/plain;charset=utf-8",
          filename: `${doc.basename}.txt`,
        });
      } else if (format === "pptx") {
        const { toPptx, PPTX_MIME } = await import("@/lib/renewal/pptx");
        downloadFile({
          data: toPptx(blocks, meta),
          mime: PPTX_MIME,
          filename: `${doc.basename}.pptx`,
        });
      } else {
        downloadFile(await buildFile(format, blocks, meta, fetchFonts));
      }
      onExported();
    } catch {
      setError("파일을 만들지 못했어요. 잠시 뒤에 다시 해 주세요.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className={
        embedded
          ? "border-line bg-bg flex h-[calc(100dvh-150px)] min-h-[560px] flex-col overflow-hidden rounded-[10px] border"
          : "bg-bg fixed inset-0 z-50 flex flex-col"
      }
      role={embedded ? "region" : "dialog"}
      aria-modal={embedded ? undefined : true}
      aria-label={`${step.label} 편집기`}
    >
      <header className="border-line flex flex-wrap items-center gap-2 border-b bg-white px-4 py-3">
        {!embedded && (
          <button type="button" onClick={onClose} className={BTN_GHOST}>
            ← 닫기
          </button>
        )}
        <h2 className="font-display text-ink mr-auto text-[18px] font-black">{step.label}</h2>
        <span className="text-muted hidden text-[13px] sm:inline">내보내기</span>
        {RENEWAL_FORMATS.map((f) => (
          <button
            key={f.value}
            type="button"
            disabled={busy !== null}
            onClick={() => void exportAs(f.value)}
            className={f.value === "hwpx" ? BTN_MAIN : BTN}
          >
            {busy === f.value ? "만드는 중…" : f.label}
          </button>
        ))}
      </header>

      <div className={`flex min-h-0 flex-1 flex-col ${embedded ? "xl:flex-row" : "lg:flex-row"}`}>
        <aside
          className={`border-line shrink-0 border-b bg-white p-4 ${
            embedded
              ? "max-h-[180px] overflow-y-auto xl:max-h-none xl:w-[230px] xl:border-r xl:border-b-0"
              : "lg:w-[300px] lg:overflow-y-auto lg:border-r lg:border-b-0"
          }`}
        >
          {choices.length > 1 && (
            <label className="text-ink block text-[14px] font-bold">
              양식 고르기
              <select
                value={kind ?? ""}
                onChange={(e) => requestReload(e.target.value as DocumentKind)}
                className="rounded-button border-line mt-1.5 block w-full border bg-white px-3 py-2 text-[15px] font-normal"
              >
                {choices.map((k) => (
                  <option key={k} value={k}>
                    {DOCUMENT_SPECS[k].title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={BTN} onClick={() => requestReload("same")}>
              양식 다시 불러오기
            </button>
            {doc.prefilled && (
              <button type="button" className={BTN} onClick={() => reload(kind, false)}>
                빈 양식으로
              </button>
            )}
          </div>

          <div className="border-line mt-4 border-t pt-4">
            <p className="text-ink text-[14px] font-bold">고른 줄</p>
            {current ? (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {KINDS.map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={current.kind === k}
                      onClick={() =>
                        setBlocks((bs) =>
                          bs.map((b) =>
                            b.id === current.id
                              ? { ...b, kind: k, text: k === "blank" ? "" : b.text }
                              : b,
                          ),
                        )
                      }
                      className={`rounded-full border px-2.5 py-1 text-[13px] ${
                        current.kind === k
                          ? "border-ink bg-ink text-white"
                          : "border-line text-ink bg-white"
                      }`}
                    >
                      {BLOCK_KIND_LABEL[k]}
                    </button>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => setBlocks((bs) => moveBlock(bs, current.id, -1))}
                  >
                    위로
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => setBlocks((bs) => moveBlock(bs, current.id, 1))}
                  >
                    아래로
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => setBlocks((bs) => insertAfter(bs, current.id))}
                  >
                    아래에 줄 더하기
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => {
                      setBlocks((bs) => bs.filter((b) => b.id !== current.id));
                      setFocus(null);
                    }}
                  >
                    줄 지우기
                  </button>
                </div>
              </>
            ) : (
              <p className="text-muted mt-1.5 text-[13px] leading-relaxed">
                문서의 줄을 누르면 바로 고칠 수 있어요. 줄의 모양(제목·본문·오른쪽 등)과 순서도
                여기서 바꿔요.
              </p>
            )}
          </div>

          {spec && (
            <div className="border-line mt-4 hidden border-t pt-4 lg:block">
              <p className="text-ink text-[14px] font-bold">쓰는 요령</p>
              <ul className="text-muted mt-1.5 list-disc space-y-1 pl-4 text-[13px] leading-relaxed">
                {spec.tips.slice(0, 4).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
              <p className="text-muted mt-3 text-[12px] leading-relaxed">
                서식 출처: {spec.officialForms.map((f) => `${f.source} ${f.name}`).join(" · ")}
              </p>
            </div>
          )}
        </aside>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5">
          <div className="mx-auto max-w-[760px]">
            <p className="text-muted mb-2 text-[13px] leading-relaxed">
              {doc.prefilled ? (
                <>
                  <strong className="text-label">
                    {AI_NOTICE} · {DRAFT_NOTICE}
                  </strong>{" "}
                  — 정리된 사실관계를 사실 칸에 미리 넣었어요. 틀린 곳이 없는지 꼭 읽어 보세요.
                </>
              ) : (
                DOCUMENT_NOTICE
              )}{" "}
              이름·주소·금액은 직접 적어 주세요. 이 문서는 이 기기 안에서만 만들어지고 저장되지
              않아요.
              {doc.idBlankRemoved && ` ${ID_BLANK_NOTICE}`}
            </p>
            <div className="border-line rounded-[6px] border bg-white px-5 py-8 shadow-sm sm:px-12 sm:py-12">
              {doc.blocks.map((b) =>
                b.kind === "blank" ? (
                  <button
                    key={b.id}
                    type="button"
                    aria-label="빈 줄"
                    onClick={() => setFocus(b.id)}
                    className={`block h-5 w-full rounded-[4px] ${focus === b.id ? "bg-honey" : "hover:bg-soft"}`}
                  />
                ) : (
                  <div
                    key={b.id}
                    className={focus === b.id ? "rounded-[4px] ring-2 ring-[var(--gold-line)]" : ""}
                  >
                    <Area
                      block={b}
                      onFocus={() => setFocus(b.id)}
                      onChange={(text) =>
                        setBlocks((bs) => bs.map((x) => (x.id === b.id ? { ...x, text } : x)))
                      }
                    />
                  </div>
                ),
              )}
              <button
                type="button"
                className="text-link mt-4 text-[14px] underline"
                onClick={() => setBlocks((bs) => insertAfter(bs, null))}
              >
                + 맨 아래에 줄 더하기
              </button>
            </div>
            {error && (
              <p role="alert" className="text-warn-text mt-3 text-[14px]">
                {error}
              </p>
            )}
            <p className="text-muted mt-3 text-[13px] leading-relaxed">{CHECK_NOTICE}</p>
          </div>
        </div>
      </div>

      {askReload !== null && (
        <div className="bg-ink/50 fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center">
          <div className="rounded-panel border-line w-full max-w-[420px] border bg-white p-6">
            <p className="text-ink text-[16px] font-bold">고친 내용이 사라져요</p>
            <p className="text-muted mt-2 text-[14px] leading-relaxed">
              양식을 다시 불러오면 지금까지 고친 내용이 지워져요.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className={BTN_MAIN}
                onClick={() => reload(askReload === "same" ? kind : askReload)}
              >
                다시 불러오기
              </button>
              <button type="button" className={BTN} onClick={() => setAskReload(null)}>
                그대로 두기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
