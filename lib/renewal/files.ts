// 리뉴얼 화면의 자료 올리기 (2026-12-03 사용자 결정) — 파일 식별과 압축 풀기. 브라우저와 테스트가 함께 쓴다.
// 압축 파일은 **브라우저 메모리 안에서만** 푼다: 서버·디스크·브라우저 저장소 어디에도 풀린 파일을 두지 않는다 (절대 규칙 4).
// 풀린 파일은 다른 자료와 같은 길(사진 줄이기·문서 글 꺼내기 → 동의 두 항목 → 판독 1회)로 간다.
// 외부 라이브러리 없이 ZIP 중앙 디렉터리를 읽고, 압축 풀기는 브라우저 기본 DecompressionStream("deflate-raw")을 쓴다.

/** 한 번에 올릴 수 있는 자료 수 (사진·문서·압축을 푼 파일 합계, 서류 분석 한도와 같다) */
export const UPLOAD_MAX_FILES = 30;
export const ZIP_LIMITS = {
  /** 압축 파일 크기 */
  zipBytes: 60 * 1024 * 1024,
  /** 푼 뒤 파일 하나의 크기 */
  entryBytes: 25 * 1024 * 1024,
  /** 푼 뒤 전체 크기 (압축 폭탄 막기) */
  totalBytes: 120 * 1024 * 1024,
  /** 중앙 디렉터리 항목 수 */
  entries: 2_000,
} as const;

export type FileKind =
  "image" | "pdf" | "hwp" | "word" | "slides" | "sheet" | "text" | "zip" | "unknown";
export const FILE_KIND_LABEL: Record<FileKind, string> = {
  image: "사진",
  pdf: "PDF",
  hwp: "한글 문서",
  word: "워드 문서",
  slides: "파워포인트",
  sheet: "엑셀",
  text: "텍스트",
  zip: "압축 파일",
  unknown: "읽을 수 없는 형식",
};

const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "").toLowerCase();
const starts = (b: Uint8Array, sig: readonly number[], at = 0) =>
  sig.every((v, i) => b[at + i] === v);

/**
 * 파일 식별: 확장자가 아니라 파일 머리(매직 바이트)를 먼저 본다 — 확장자가 틀리거나 없는 파일도 알아본다.
 * ZIP 꼴(docx·hwpx·pptx·xlsx)과 OLE 꼴(hwp)은 머리가 같아 확장자로 나눈다.
 */
export function identifyFile(name: string, head: Uint8Array): FileKind {
  const ext = extOf(name);
  if (starts(head, [0xff, 0xd8, 0xff])) return "image";
  if (starts(head, [0x89, 0x50, 0x4e, 0x47])) return "image";
  if (starts(head, [0x52, 0x49, 0x46, 0x46]) && starts(head, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image";
  }
  if (starts(head, [0x47, 0x49, 0x46, 0x38]) || starts(head, [0x42, 0x4d])) return "image";
  if (starts(head, [0x25, 0x50, 0x44, 0x46])) return "pdf";
  if (starts(head, [0x50, 0x4b, 0x03, 0x04]) || starts(head, [0x50, 0x4b, 0x05, 0x06])) {
    if (ext === "hwpx") return "hwp";
    if (ext === "docx") return "word";
    if (ext === "pptx") return "slides";
    if (ext === "xlsx") return "sheet";
    return "zip";
  }
  if (starts(head, [0xd0, 0xcf, 0x11, 0xe0])) return ext === "hwp" ? "hwp" : "unknown";
  if (["txt", "md", "csv"].includes(ext)) return "text";
  // 머리로 알 수 없는 사진 형식(HEIC 등)은 브라우저가 풀 수 있는지에 달려 있어 확장자로만 사진이라 본다
  if (["jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif"].includes(ext)) return "image";
  return "unknown";
}

/** 판독으로 보낼 수 있는 종류 (그 밖은 목록에 '읽을 수 없는 형식'으로만 보인다) */
export const isReadableKind = (k: FileKind) => k !== "unknown" && k !== "zip";

/** 파일 종류에 맞는 MIME — 압축에서 꺼낸 파일에는 브라우저가 종류를 붙여 주지 않는다 */
export function mimeOf(name: string, kind: FileKind): string {
  const ext = extOf(name);
  if (kind === "pdf") return "application/pdf";
  if (kind === "image") {
    if (ext === "png") return "image/png";
    if (ext === "webp") return "image/webp";
    if (ext === "gif") return "image/gif";
    if (ext === "bmp") return "image/bmp";
    if (ext === "heic" || ext === "heif") return "image/heic";
    return "image/jpeg";
  }
  return "application/octet-stream";
}

// --- ZIP ------------------------------------------------------------------------------------
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

export type ZipEntryInfo = {
  /** 압축 안의 경로 (폴더 포함, '/' 구분) */
  path: string;
  method: number;
  compressedSize: number;
  size: number;
  /** 로컬 헤더 자리 */
  offset: number;
  encrypted: boolean;
};

export type ZipError = "not_zip" | "too_large" | "too_many" | "encrypted";

const safeDecode = (bytes: Uint8Array, label: string): string | null => {
  try {
    return new TextDecoder(label, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
};

/**
 * 압축 안 파일 이름. UTF-8 표시(일반 목적 비트 11)가 없으면 윈도우 기본 압축이 쓰는 한글 인코딩(EUC-KR 계열)일 수 있어
 * UTF-8로 풀리지 않을 때 그쪽으로 읽는다.
 */
export function decodeZipName(bytes: Uint8Array, utf8Flag: boolean): string {
  if (utf8Flag) return new TextDecoder().decode(bytes);
  return (
    safeDecode(bytes, "utf-8") ?? safeDecode(bytes, "euc-kr") ?? new TextDecoder().decode(bytes)
  );
}

/** 운영체제가 끼워 넣는 파일·숨김 파일·폴더 항목 */
export const isJunkPath = (path: string) =>
  path.endsWith("/") ||
  path.startsWith("__MACOSX/") ||
  path.split("/").some((seg) => seg.startsWith(".")) ||
  /(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path);

/** 중앙 디렉터리를 읽어 파일 목록(구조)을 낸다. 폴더·운영체제 파일은 뺀다 */
export function listZip(
  buf: Uint8Array,
): { ok: true; entries: ZipEntryInfo[] } | { ok: false; error: ZipError } {
  if (buf.length > ZIP_LIMITS.zipBytes) return { ok: false, error: "too_large" };
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (u32(buf, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return { ok: false, error: "not_zip" };
  const count = u16(buf, eocd + 10);
  if (count > ZIP_LIMITS.entries) return { ok: false, error: "too_many" };
  let p = u32(buf, eocd + 16);
  const entries: ZipEntryInfo[] = [];
  let total = 0;
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (u32(buf, p) !== 0x02014b50) break;
    const flags = u16(buf, p + 8);
    const method = u16(buf, p + 10);
    const compressedSize = u32(buf, p + 20);
    const size = u32(buf, p + 24);
    const nameLen = u16(buf, p + 28);
    const extraLen = u16(buf, p + 30);
    const commentLen = u16(buf, p + 32);
    const offset = u32(buf, p + 42);
    const path = decodeZipName(buf.subarray(p + 46, p + 46 + nameLen), (flags & 0x0800) !== 0)
      .replace(/\\/g, "/")
      .replace(/^\/+/, "");
    p += 46 + nameLen + extraLen + commentLen;
    if (isJunkPath(path) || path.split("/").includes("..")) continue;
    if (flags & 0x0001) return { ok: false, error: "encrypted" };
    total += size;
    if (size > ZIP_LIMITS.entryBytes || total > ZIP_LIMITS.totalBytes) {
      return { ok: false, error: "too_large" };
    }
    entries.push({ path, method, compressedSize, size, offset, encrypted: false });
  }
  return { ok: true, entries };
}

async function inflateRaw(data: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({
    start(c) {
      c.enqueue(data as BufferSource);
      c.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    // 목록에 적힌 크기를 믿지 않고 실제로 푼 크기로 다시 막는다
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("too_large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** 항목 하나를 푼다. 지원하지 않는 압축 방식이면 null */
export async function readZipEntry(buf: Uint8Array, e: ZipEntryInfo): Promise<Uint8Array | null> {
  if (e.offset + 30 > buf.length || u32(buf, e.offset) !== 0x04034b50) return null;
  const start = e.offset + 30 + u16(buf, e.offset + 26) + u16(buf, e.offset + 28);
  const raw = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return raw.slice();
  if (e.method === 8) return inflateRaw(raw, ZIP_LIMITS.entryBytes).catch(() => null);
  return null;
}

/** 폴더 구조 한눈에: 폴더 경로별 파일 수 (맨 위 폴더는 "") */
export function folderCounts(paths: readonly string[]): { folder: string; count: number }[] {
  const map = new Map<string, number>();
  for (const p of paths) {
    const at = p.lastIndexOf("/");
    const folder = at < 0 ? "" : p.slice(0, at);
    map.set(folder, (map.get(folder) ?? 0) + 1);
  }
  return [...map].map(([folder, count]) => ({ folder, count }));
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);
