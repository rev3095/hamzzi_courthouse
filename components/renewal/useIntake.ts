"use client";
// 리뉴얼 화면의 자료 올리기: 고른 파일을 식별하고(파일 머리로), 압축 파일은 브라우저 메모리 안에서 풀어
// 안의 파일을 하나씩 같은 길(사진 줄이기·문서 글 꺼내기)로 준비한다. 이 단계에서는 서버로 아무것도 보내지 않는다.
// 풀린 파일·사진은 화면 메모리에만 있고 브라우저 저장소에 넣지 않는다 (절대 규칙 4).
import { useCallback, useRef, useState } from "react";
import { CASEFILE_LIMITS } from "@/lib/casefile/limits";
import { prepareAttachment, type PreparedImage } from "@/lib/client/casefile";
import type { EvidenceKind } from "@/lib/renewal/flow";
import {
  UPLOAD_MAX_FILES,
  baseName,
  folderCounts,
  identifyFile,
  isReadableKind,
  listZip,
  mimeOf,
  readZipEntry,
  type FileKind,
} from "@/lib/renewal/files";

export type IntakeItem = {
  id: string;
  name: string;
  /** 압축에서 나온 파일이면 압축 안 경로 */
  path: string;
  /** 압축에서 나온 파일이면 그 압축 파일 이름 */
  from: string;
  kind: FileKind;
  prepared: PreparedImage | null;
  /** 읽지 못한 이유 (사용자 문장) */
  error: string | null;
  evidence: { kind: EvidenceKind; note: string } | null;
};

export type ZipSummary = {
  name: string;
  total: number;
  folders: { folder: string; count: number }[];
};

const PREPARE_ERROR: Record<string, string> = {
  not_image: "사진으로 읽지 못했어요",
  decode_failed: "파일을 열지 못했어요",
  too_large: "파일이 너무 커요",
  empty: "글자를 찾지 못했어요",
  unsupported: "읽을 수 없는 형식이에요",
};
const ZIP_ERROR: Record<string, string> = {
  not_zip: "압축 파일을 열지 못했어요",
  too_large: "압축을 풀면 너무 커요",
  too_many: "압축 안에 파일이 너무 많아요",
  encrypted: "암호가 걸린 압축 파일은 풀 수 없어요",
};

const headOf = async (file: Blob) => new Uint8Array(await file.slice(0, 16).arrayBuffer());

async function prepareOne(
  file: File,
  kind: FileKind,
  meta: { path: string; from: string },
): Promise<IntakeItem> {
  const base = {
    id: crypto.randomUUID(),
    name: file.name,
    path: meta.path,
    from: meta.from,
    kind,
    evidence: null,
  };
  if (!isReadableKind(kind)) return { ...base, prepared: null, error: PREPARE_ERROR.unsupported };
  // 압축에서 꺼냈거나 종류가 비어 있는 파일은 식별한 종류로 다시 감싼다 (사진 줄이기는 file.type을 본다)
  const typed =
    (kind === "image" && !file.type.startsWith("image/")) ||
    (kind === "pdf" && file.type !== "application/pdf")
      ? new File([file], file.name, { type: mimeOf(file.name, kind) })
      : file;
  const r = await prepareAttachment(typed).catch(() => ({
    ok: false as const,
    error: "decode_failed" as const,
  }));
  return r.ok
    ? { ...base, prepared: r.image, error: null }
    : { ...base, prepared: null, error: PREPARE_ERROR[r.error] ?? PREPARE_ERROR.unsupported };
}

export function useIntake() {
  const [items, setItems] = useState<IntakeItem[]>([]);
  const [zips, setZips] = useState<ZipSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const count = useRef(0);

  const add = useCallback(async (files: File[]): Promise<IntakeItem[]> => {
    if (files.length === 0) return [];
    setBusy(true);
    setNotice(null);
    const added: IntakeItem[] = [];
    const room = () => UPLOAD_MAX_FILES - count.current - added.length;
    let over = false;
    try {
      for (const file of files) {
        const kind = identifyFile(file.name, await headOf(file));
        if (kind !== "zip") {
          if (room() <= 0) {
            over = true;
            break;
          }
          added.push(await prepareOne(file, kind, { path: "", from: "" }));
          continue;
        }
        const buf = new Uint8Array(await file.arrayBuffer());
        const listed = listZip(buf);
        if (!listed.ok) {
          setNotice(`${file.name}: ${ZIP_ERROR[listed.error]}`);
          continue;
        }
        setZips((z) => [
          ...z,
          {
            name: file.name,
            total: listed.entries.length,
            folders: folderCounts(listed.entries.map((e) => e.path)),
          },
        ]);
        for (const entry of listed.entries) {
          if (room() <= 0) {
            over = true;
            break;
          }
          const bytes = await readZipEntry(buf, entry);
          const name = baseName(entry.path);
          if (!bytes) {
            added.push({
              id: crypto.randomUUID(),
              name,
              path: entry.path,
              from: file.name,
              kind: "unknown",
              prepared: null,
              error: "압축을 풀지 못했어요",
              evidence: null,
            });
            continue;
          }
          const inner = identifyFile(name, bytes.subarray(0, 16));
          // 압축 안의 압축은 풀지 않는다
          const innerFile = new File([bytes as BlobPart], name, { type: mimeOf(name, inner) });
          added.push(
            inner === "zip"
              ? {
                  id: crypto.randomUUID(),
                  name,
                  path: entry.path,
                  from: file.name,
                  kind: "zip",
                  prepared: null,
                  error: "압축 안의 압축 파일은 풀지 않아요",
                  evidence: null,
                }
              : await prepareOne(innerFile, inner, { path: entry.path, from: file.name }),
          );
        }
      }
    } finally {
      count.current += added.length;
      setItems((cur) => [...cur, ...added]);
      setBusy(false);
    }
    if (over)
      setNotice(
        `자료는 한 번에 ${UPLOAD_MAX_FILES}개까지 올릴 수 있어요. 넘는 파일은 빼 두었어요.`,
      );
    return added;
  }, []);

  const remove = useCallback((id: string) => {
    setItems((cur) => {
      const hit = cur.find((i) => i.id === id);
      if (hit?.prepared?.previewUrl) URL.revokeObjectURL(hit.prepared.previewUrl);
      const next = cur.filter((i) => i.id !== id);
      count.current = next.length;
      return next;
    });
  }, []);

  const setEvidence = useCallback((id: string, evidence: IntakeItem["evidence"]) => {
    setItems((cur) => cur.map((i) => (i.id === id ? { ...i, evidence } : i)));
  }, []);

  const clear = useCallback(() => {
    setItems((cur) => {
      for (const i of cur) if (i.prepared?.previewUrl) URL.revokeObjectURL(i.prepared.previewUrl);
      return [];
    });
    setZips([]);
    count.current = 0;
  }, []);

  return { items, zips, busy, notice, add, remove, setEvidence, clear };
}

/** 판독으로 보낼 수 있게 준비된 자료 */
export const readableOf = (items: readonly IntakeItem[]) =>
  items.flatMap((i) => (i.prepared ? [i.prepared] : []));

/**
 * 적은 글·증거 목록·문서에서 꺼낸 글을 합쳐 글 전체 한도 안으로 맞춘다 (사연이 먼저, 문서 글은 남는 만큼 고르게).
 * 사진·PDF는 그대로 둔다 (전체 크기는 보내기 직전 fitToBudget이 맞춘다).
 */
export function withNarrative(
  narrative: string,
  evidenceList: string,
  files: readonly PreparedImage[],
): PreparedImage[] {
  const text = (name: string, body: string): PreparedImage => ({
    kind: "text",
    id: crypto.randomUUID(),
    name,
    text: body,
    previewUrl: "",
  });
  // 적은 글과 증거 목록은 한 글로 합친다 (서버가 받는 자료 수에서 한 자리만 쓰게)
  const body = [narrative.trim(), evidenceList].filter(Boolean).join("\n\n");
  const lead = body ? [text("사연.txt", body)] : [];
  const used = lead.reduce((n, i) => n + (i.kind === "text" ? i.text.length : 0), 0);
  const docs = files.filter((f) => f.kind === "text");
  const per =
    docs.length > 0
      ? Math.floor(Math.max(0, CASEFILE_LIMITS.maxTextChars - used) / docs.length)
      : 0;
  return [
    ...lead,
    ...files.flatMap((f): PreparedImage[] => {
      if (f.kind !== "text") return [f];
      return per >= 200 ? [{ ...f, text: f.text.slice(0, per) }] : [];
    }),
  ];
}

/** 적은 글 한 자리를 더해도 한 번에 읽을 수 있는 자료 수 안인지 (서버 한도 CASEFILE_LIMITS.maxImages) */
export const fitsOneRead = (narrative: string, files: readonly PreparedImage[]) =>
  files.length + (narrative.trim() || files.length > 0 ? 1 : 0) <= CASEFILE_LIMITS.maxImages;

/** 사진·PDF 전체 크기가 한 번에 보낼 수 있는 양을 넘는지 (PDF는 줄일 수 없다) */
export const pdfTooLarge = (files: readonly PreparedImage[]) =>
  files.reduce((n, f) => n + (f.kind === "pdf" ? f.data.length : 0), 0) >
  CASEFILE_LIMITS.maxTotalChars - 400_000;
