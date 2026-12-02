"use client";
// 리뉴얼 화면의 입력 단계 (2026-12-03 사용자 결정).
// - 원고 쪽: 있었던 일을 길게 풀어 적고 증거를 붙인다. 증거를 붙이면 작은 창에서 어떤 증거인지 받는다.
// - 피고 쪽: 받은 문서·소송 자료를 모두 올린다. 사진·글이 많으면 압축 파일 하나로 올리고, 브라우저 안에서 풀어 구조를 보인다.
// 여기서는 서버로 아무것도 보내지 않는다 — 보내기는 '정리하기'를 누르고 동의 두 항목을 받은 뒤 한 번뿐이다.
import { useRef, useState } from "react";
import {
  EVIDENCE_KINDS,
  EVIDENCE_NOTE_CHARS,
  sideName,
  trackName,
  type EvidenceKind,
  type Side,
  type Track,
} from "@/lib/renewal/flow";
import { FILE_KIND_LABEL, UPLOAD_MAX_FILES } from "@/lib/renewal/files";
import { Modal } from "../Modal";
import { BTN, BTN_GHOST, BTN_MAIN, CARD, H1, LEAD, STEP_TAG } from "./ui";
import type { IntakeItem, useIntake } from "./useIntake";

export const NARRATIVE_MAX = 12_000;
const ACCEPT =
  "image/*,application/pdf,.pdf,.hwp,.hwpx,.docx,.pptx,.xlsx,.txt,.md,.csv,.zip,application/zip,application/x-zip-compressed";

function EvidenceDialog({
  item,
  onSave,
  onClose,
}: {
  item: IntakeItem;
  onSave: (e: { kind: EvidenceKind; note: string }) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<EvidenceKind>(item.evidence?.kind ?? EVIDENCE_KINDS[0]);
  const [note, setNote] = useState(item.evidence?.note ?? "");
  return (
    <Modal title="어떤 증거인가요?" onClose={onClose}>
      <p className="text-muted text-[14px] break-all">{item.name}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {EVIDENCE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={`rounded-full border px-3 py-1.5 text-[14px] ${
              kind === k ? "border-ink bg-ink text-white" : "border-line text-ink bg-white"
            }`}
          >
            {k}
          </button>
        ))}
      </div>
      <label className="text-ink mt-4 block text-[14px] font-bold">
        한 줄 설명 (선택)
        <input
          value={note}
          maxLength={EVIDENCE_NOTE_CHARS}
          onChange={(e) => setNote(e.target.value)}
          placeholder="예: 계약을 끝내겠다고 알린 문자"
          className="rounded-button border-line focus:border-gold mt-1.5 block w-full border bg-white px-3 py-2 text-[15px] font-normal outline-none"
        />
      </label>
      <div className="mt-5 flex gap-2">
        <button type="button" className={BTN_MAIN} onClick={() => onSave({ kind, note })}>
          저장
        </button>
        <button type="button" className={BTN} onClick={onClose}>
          나중에
        </button>
      </div>
    </Modal>
  );
}

export function RenewalIntake({
  setup,
  intake,
  narrative,
  onNarrative,
  busy,
  error,
  onBack,
  onSubmit,
}: {
  setup: { tracks: Track[]; side: Side };
  intake: ReturnType<typeof useIntake>;
  narrative: string;
  onNarrative: (v: string) => void;
  /** 정리하는 중의 진행 문구 (없으면 쉬는 중) */
  busy: string | null;
  error: string | null;
  onBack: () => void;
  onSubmit: () => void;
}) {
  const plaintiff = setup.side === "plaintiff";
  const picker = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<string[]>([]);
  const [over, setOver] = useState(false);
  const ready = intake.items.filter((i) => i.prepared).length;
  const failed = intake.items.length - ready;
  const canSubmit =
    !busy && !intake.busy && (plaintiff ? narrative.trim().length >= 20 || ready > 0 : ready > 0);

  const addFiles = async (files: File[]) => {
    const added = await intake.add(files);
    // 원고 쪽: 붙인 증거마다 어떤 증거인지 차례로 묻는다
    if (plaintiff) setAsking((q) => [...q, ...added.filter((a) => a.prepared).map((a) => a.id)]);
  };
  const askingId = asking.find((id) => intake.items.some((i) => i.id === id));
  const askingItem = intake.items.find((i) => i.id === askingId) ?? null;

  return (
    <section className="mx-auto w-full max-w-[820px] px-4 pt-8 pb-16">
      <button type="button" onClick={onBack} className={BTN_GHOST} disabled={!!busy}>
        ← 처음으로
      </button>
      <p className="mt-2">
        <span className={STEP_TAG}>
          {trackName(setup.tracks)} · {sideName(setup.side, setup.tracks)}
        </span>
      </p>
      <h1 className={`${H1} mt-3`}>
        {plaintiff ? "무슨 일이 있었는지 적어 주세요" : "받은 문서를 모두 올려 주세요"}
      </h1>
      <p className={LEAD}>
        {plaintiff
          ? "언제, 누구와, 어떤 일이 오갔는지 생각나는 대로 길게 적어도 돼요. 시간순으로 정리해 드려요."
          : "소장·고소장·내용증명과 함께 온 자료를 전부 올리면 어떤 문서인지 알아보고 읽어서 정리해요."}
      </p>

      {plaintiff && (
        <div className={`${CARD} mt-6`}>
          <label htmlFor="rn-narrative" className="text-ink text-[16px] font-bold">
            있었던 일
          </label>
          <textarea
            id="rn-narrative"
            value={narrative}
            maxLength={NARRATIVE_MAX}
            onChange={(e) => onNarrative(e.target.value)}
            rows={10}
            placeholder={
              "예) 2026년 3월 2일 집주인과 원룸 계약을 맺고 보증금을 보냈어요. 9월 14일에 계약을 끝내겠다고 문자로 알렸고…\n\n누가 누구와 어떤 사이인지, 서로 어떤 말과 행동이 오갔는지도 적어 주세요."
            }
            className="rounded-card border-line text-ink placeholder:text-muted/60 focus:border-gold mt-2 block w-full border bg-white px-4 py-3 text-[16px] leading-relaxed outline-none"
          />
          <p className="text-muted mt-1.5 flex justify-between text-[13px]">
            <span>날짜를 함께 적으면 시간축이 더 정확해져요.</span>
            <span>
              {narrative.length.toLocaleString()} / {NARRATIVE_MAX.toLocaleString()}자
            </span>
          </p>
        </div>
      )}

      <div className={`${CARD} mt-4`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-ink text-[16px] font-bold">
            {plaintiff ? "증거 자료 (선택)" : "받은 문서·자료"}
          </h2>
          <span className="text-muted text-[13px]">
            {intake.items.length} / {UPLOAD_MAX_FILES}개
          </span>
        </div>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void addFiles([...e.dataTransfer.files]);
          }}
          className={`rounded-card mt-3 border-2 border-dashed px-4 py-7 text-center transition ${
            over ? "border-ink bg-honey" : "border-line bg-soft"
          }`}
        >
          <p className="text-ink text-[16px] font-bold">파일을 여기에 끌어다 놓으세요</p>
          <p className="text-muted mt-1 text-[14px] leading-relaxed">
            사진·PDF·한글·워드·파워포인트·엑셀·텍스트, 한 번에 {UPLOAD_MAX_FILES}개까지.
            <br />
            사진이나 글 파일이 많으면{" "}
            <strong className="text-ink">압축 파일(.zip) 하나로 묶어</strong> 올려 주세요 — 이 기기
            안에서 풀어 읽어요.
          </p>
          <button
            type="button"
            className={`${BTN} mt-4`}
            disabled={intake.busy || !!busy}
            onClick={() => picker.current?.click()}
          >
            {intake.busy ? "파일 확인하는 중…" : "파일 고르기"}
          </button>
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
        </div>

        {intake.notice && (
          <p role="status" className="text-warn-text mt-3 text-[14px]">
            {intake.notice}
          </p>
        )}

        {intake.zips.map((z) => (
          <div key={z.name} className="rounded-card bg-note border-note-line mt-3 border p-3">
            <p className="text-ink text-[14px] font-bold break-all">
              압축을 풀었어요 · {z.name} (파일 {z.total}개)
            </p>
            <ul className="text-muted mt-1 text-[13px] leading-relaxed">
              {z.folders.map((f) => (
                <li key={f.folder} className="break-all">
                  📁 {f.folder || "맨 위"} — {f.count}개
                </li>
              ))}
            </ul>
          </div>
        ))}

        {intake.items.length > 0 && (
          <ul className="mt-3 divide-y divide-[var(--line)]">
            {intake.items.map((i) => (
              <li key={i.id} className="flex items-center gap-3 py-2.5">
                {i.prepared?.previewUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- 이 기기 메모리의 미리보기(blob 주소)
                  <img
                    src={i.prepared.previewUrl}
                    alt=""
                    className="border-line size-11 shrink-0 rounded-[6px] border object-cover"
                  />
                ) : (
                  <span className="bg-cream text-ink flex size-11 shrink-0 items-center justify-center rounded-[6px] text-[11px] font-bold">
                    {FILE_KIND_LABEL[i.kind].slice(0, 3)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-[15px] font-semibold">{i.name}</p>
                  <p className={`text-[13px] ${i.error ? "text-warn-text" : "text-muted"}`}>
                    {FILE_KIND_LABEL[i.kind]}
                    {i.from ? ` · ${i.path}` : ""}
                    {i.error ? ` · ${i.error}` : ""}
                    {i.evidence
                      ? ` · ${i.evidence.kind}${i.evidence.note ? ` — ${i.evidence.note}` : ""}`
                      : ""}
                  </p>
                </div>
                {plaintiff && i.prepared && (
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => setAsking((q) => [i.id, ...q.filter((x) => x !== i.id)])}
                  >
                    {i.evidence ? "설명 고치기" : "설명 적기"}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`${i.name} 빼기`}
                  className={BTN_GHOST}
                  onClick={() => intake.remove(i.id)}
                >
                  빼기
                </button>
              </li>
            ))}
          </ul>
        )}
        {failed > 0 && (
          <p className="text-muted mt-2 text-[13px]">
            읽을 수 없는 파일 {failed}개는 빼고 정리해요.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="text-warn-text mt-4 text-[15px]">
          {error}
        </p>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_MAIN} disabled={!canSubmit} onClick={onSubmit}>
          {busy ?? (plaintiff ? "사실관계 정리하기" : "읽고 정리하기")}
        </button>
        <span className="text-muted text-[13px] leading-relaxed">
          누르면 보내기 전에 동의 두 가지를 먼저 여쭤봐요.
        </span>
      </div>

      {askingItem && (
        <EvidenceDialog
          key={askingItem.id}
          item={askingItem}
          onSave={(e) => {
            intake.setEvidence(askingItem.id, e);
            setAsking((q) => q.filter((x) => x !== askingItem.id));
          }}
          onClose={() => setAsking((q) => q.filter((x) => x !== askingItem.id))}
        />
      )}
    </section>
  );
}
