// 리뉴얼 화면의 문서 편집기 (2026-12-03 사용자 결정) — 순수 규칙. 모델을 부르지 않는다.
// 설문처럼 칸을 하나씩 묻지 않고 공식 서식을 문서째 불러와(빈칸은 비워 둔 채) 바로 고쳐 쓴다.
// 서식 문안·순서는 lib/documents(공식 기관 서식)의 채우기를 그대로 쓴다 — 새 문장·숫자를 만들지 않는다 (절대 규칙 3).
// 편집·내보내기는 브라우저 안에서만 하고 문서 내용을 서버로 보내지 않는다.
import { fillBlocks, type Block } from "@/lib/documents/fill";
import { DOCUMENT_SPECS, FACTS_FIELD } from "@/lib/documents/policy";
import { sortFacts, type MatterData } from "@/lib/matters/model";
import type { DocumentKind } from "@/lib/procedure/steps";

export type EditorBlock = Block & { id: string };
export type EditorDoc = { title: string; basename: string; blocks: EditorBlock[] };

let seq = 0;
export const blockId = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;
const withIds = (blocks: readonly Block[]): EditorBlock[] =>
  blocks.map((b) => ({ ...b, id: blockId() }));

/**
 * 편집기는 문서의 줄을 화면에서 바로 고치므로 공식 서식의 주민등록번호·생년월일 빈칸을 싣지 않는다
 * (사용자 결정 2026-12-03, F-007 — 이 번호는 받지 않는다). 낼 때 종이에 직접 적도록 화면이 안내한다.
 * 본인 입금 계좌를 적는 줄(입금은행·예금주·계좌번호)도 줄째 뺀다 — 필요하면 사용자가 줄을 더해 직접 적는다.
 * 고소장의 상대방 계좌 줄은 본인 정보가 아니라 사건 내용이어서 그대로 둔다.
 */
const ACCOUNT_LINE = /입금은행:.*계좌번호:/;
const ID_BLANK = /\s*\((?:주민등록번호|생년월일):[\s-]*\)/g;
export const ID_BLANK_NOTICE =
  "주민등록번호·생년월일·입금 계좌 칸은 뺐어요. 햄찌법원은 이 정보를 받지 않으니, 필요한 서류에는 내기 전에 직접 적어 주세요. 꼭 넣어야 하면 줄 더하기로 직접 적을 수 있어요.";

/** 정리된 사실관계를 문서에 넣을 글로: 시간순, 한 줄에 한 가지 */
export function factsText(data: MatterData, maxChars = 2_800): string {
  const lines: string[] = [];
  let length = 0;
  for (const f of sortFacts([...data.facts])) {
    const line = `${f.when ? `${f.when} ` : ""}${f.what}`.trim();
    if (!line) continue;
    if (length + line.length + 1 > maxChars) break;
    lines.push(line);
    length += line.length + 1;
  }
  return lines.join("\n");
}

export const demandsText = (data: MatterData) =>
  data.demands
    .map((d) => `${d.what}${d.due ? ` (${d.due})` : ""}`.trim())
    .filter(Boolean)
    .join("\n");

/** 사건 자료에서 서식에 미리 넣을 값. 사실관계 칸과 요구 칸만 — 이름·주소·금액은 사용자가 직접 적는다 */
export function prefillOf(kind: DocumentKind, data: MatterData | null): Record<string, string> {
  if (!data) return {};
  const out: Record<string, string> = {};
  const facts = factsText(data);
  const key = FACTS_FIELD[kind] ?? (kind === "criminal-complaint" ? "damageDetail" : undefined);
  if (key && facts) out[key] = facts;
  if (kind === "demand-letter") {
    const demands = demandsText(data);
    if (demands) out.demand = demands;
  }
  return out;
}

/**
 * 공식 서식을 문서로 불러온다. 값이 없는 칸은 빈칸으로 두고(고르는 칸은 처음 값) 문서에서 바로 채운다.
 * prefilled = 사건 자료에서 미리 넣은 칸이 있는지 (있으면 화면이 AI 정리 초안임을 알린다).
 */
export function loadTemplate(
  kind: DocumentKind,
  prefill: Record<string, string> = {},
): EditorDoc & { prefilled: boolean; idBlankRemoved: boolean } {
  const spec = DOCUMENT_SPECS[kind];
  const values: Record<string, string> = {};
  for (const f of spec.fields) {
    values[f.key] =
      f.defaultValue ?? (f.type === "choice" && !f.optional ? (f.options?.[0]?.value ?? "") : "");
  }
  let prefilled = false;
  for (const [k, v] of Object.entries(prefill)) {
    if (k in values && v.trim()) {
      values[k] = v;
      prefilled = true;
    }
  }
  const filled = fillBlocks(kind, values);
  let idBlankRemoved = false;
  const kept = filled.blocks.filter((b) => !ACCOUNT_LINE.test(b.text));
  if (kept.length !== filled.blocks.length) idBlankRemoved = true;
  const blocks = kept.map((b) => {
    // 값이 없는 칸이 "undefined"로 찍히지 않게
    const text = b.text.replace(/undefined/g, "");
    const cleaned = text.replace(ID_BLANK, "");
    if (cleaned !== text) idBlankRemoved = true;
    return { ...b, text: cleaned };
  });
  return {
    title: filled.title,
    basename: filled.basename,
    blocks: withIds(blocks),
    prefilled,
    idBlankRemoved,
  };
}

/** 맞는 공식 서식이 없는 단계: 제목·날짜·서명줄만 있는 빈 문서 */
export function blankDoc(title: string): EditorDoc {
  return {
    title,
    basename: title.replace(/\s+/g, ""),
    blocks: withIds([
      { kind: "title", text: title },
      { kind: "blank", text: "" },
      { kind: "text", text: "" },
      { kind: "blank", text: "" },
      { kind: "center", text: "        년      월      일" },
      { kind: "right", text: "작성자                 (서명 또는 인)" },
    ]),
  };
}

export const BLOCK_KIND_LABEL: Record<Block["kind"], string> = {
  title: "제목",
  heading: "소제목",
  text: "본문",
  center: "가운데",
  right: "오른쪽",
  blank: "빈 줄",
};

/** 내보낼 블록: 편집용 id를 떼고, 빈 줄이 아닌데 글이 없는 본문은 빈 줄로 */
export function exportBlocks(blocks: readonly EditorBlock[]): Block[] {
  return blocks.map(({ kind, text }) =>
    kind !== "blank" && !text.trim() ? { kind: "blank", text: "" } : { kind, text },
  );
}

export function insertAfter(
  blocks: readonly EditorBlock[],
  id: string | null,
  kind: Block["kind"] = "text",
): EditorBlock[] {
  const fresh: EditorBlock = { id: blockId(), kind, text: "" };
  const at = id ? blocks.findIndex((b) => b.id === id) : blocks.length - 1;
  return [...blocks.slice(0, at + 1), fresh, ...blocks.slice(at + 1)];
}

export function moveBlock(blocks: readonly EditorBlock[], id: string, dir: -1 | 1): EditorBlock[] {
  const at = blocks.findIndex((b) => b.id === id);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= blocks.length) return [...blocks];
  const out = [...blocks];
  [out[at], out[to]] = [out[to], out[at]];
  return out;
}

/** 내보내기 형식 (리뉴얼 화면): 기존 세 형식 + 파워포인트 + 텍스트 */
export const RENEWAL_FORMATS = [
  { value: "hwpx", label: "한글", ext: "hwpx" },
  { value: "docx", label: "워드", ext: "docx" },
  { value: "pdf", label: "PDF", ext: "pdf" },
  { value: "pptx", label: "파워포인트", ext: "pptx" },
  { value: "txt", label: "텍스트", ext: "txt" },
] as const;
export type RenewalFormat = (typeof RENEWAL_FORMATS)[number]["value"];
