// 리뉴얼 화면(베타)의 순수 규칙 검사 — 진행 단계, 시간축 배치, 파일 식별·압축 풀기, 문서 편집기, 파워포인트 내보내기, 예시 자료.
// 모델을 부르지 않는다 (비용 0). HZ_EXPORT_DIR을 주면 내보내기 파일을 그 폴더에 써서 눈으로 확인할 수 있다.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import { isAssertive } from "@/lib/ai/policy";
import { buildFile } from "@/lib/documents/export";
import { crc32, zipStore } from "@/lib/documents/export/zip";
import { DOCUMENT_KINDS, MatterDataZ } from "./test-deps";
import { emptyMatter, type MatterData } from "@/lib/matters/model";
import { LEGACY_SLACK_MS, legacyPlanFits, planFits, planKey } from "./plan-fit";
import {
  blankDoc,
  exportBlocks,
  factsText,
  insertAfter,
  loadTemplate,
  moveBlock,
  prefillOf,
} from "./editor";
import {
  decodeZipName,
  folderCounts,
  identifyFile,
  isJunkPath,
  listZip,
  readZipEntry,
} from "./files";
import {
  currentStep,
  docSteps,
  evidenceListText,
  isReady,
  mySideOf,
  sideName,
  toggleTrack,
  trackName,
} from "./flow";
import { SLIDE_LINES, slideXml, toPptx, toSlides } from "./pptx";
import { SAMPLE_MATTER, SAMPLE_NARRATIVE, SAMPLE_PLAN } from "./sample";
import { RENEWAL_EXAMPLES } from "./examples";
import { splitByMarks } from "./marks";
import { PLAN_DOCS } from "@/lib/ai/deep-policy";
import { LEANING } from "@/lib/matters/preset-screen";
import { scanInput } from "@/lib/pii";
import { actorOf, buildTimeline, wrapText } from "./timeline";

describe("리뉴얼 진행 단계 (flow)", () => {
  test("민사·형사는 하나 또는 둘 다, 순서는 민사 먼저", () => {
    expect(toggleTrack([], "criminal")).toEqual(["criminal"]);
    expect(toggleTrack(["criminal"], "civil")).toEqual(["civil", "criminal"]);
    expect(toggleTrack(["civil", "criminal"], "civil")).toEqual(["criminal"]);
    expect(trackName(["civil", "criminal"])).toBe("민·형사");
  });

  test("둘 다 골라야 시작할 수 있고, 자리 이름은 고른 종류를 따른다", () => {
    expect(isReady({ tracks: [], side: "plaintiff" })).toBe(false);
    expect(isReady({ tracks: ["civil"], side: null })).toBe(false);
    expect(isReady({ tracks: ["civil"], side: "defendant" })).toBe(true);
    expect(sideName("plaintiff", ["civil"])).toBe("원고");
    expect(sideName("defendant", ["criminal"])).toBe("피고소인");
    expect(sideName("plaintiff", ["civil", "criminal"])).toBe("원고·고소인");
    expect(mySideOf("defendant")).toBe("respondent");
  });

  test("원고는 내용증명부터, 고른 종류의 소장·고소장으로 넘어간다", () => {
    expect(docSteps({ tracks: ["civil"], side: "plaintiff" }).map((s) => s.id)).toEqual([
      "demand-letter",
      "complaint",
    ]);
    expect(docSteps({ tracks: ["civil", "criminal"], side: "plaintiff" }).map((s) => s.id)).toEqual(
      ["demand-letter", "complaint", "criminal-complaint"],
    );
  });

  test("이미 보낸 문서를 건너뛰면 다음 문서가 지금 차례가 된다", () => {
    const steps = docSteps({ tracks: ["civil", "criminal"], side: "plaintiff" });
    expect(currentStep(steps, {})).toBe("demand-letter");
    expect(currentStep(steps, { "demand-letter": "skipped" })).toBe("complaint");
    expect(currentStep(steps, { "demand-letter": "skipped", complaint: "done" })).toBe(
      "criminal-complaint",
    );
  });

  test("피고는 답변 문서를 쓴다 (형사는 공식 서식이 없어 빈 문서)", () => {
    const civil = docSteps({ tracks: ["civil"], side: "defendant" });
    expect(civil[0].kind).toBe("answer");
    const criminal = docSteps({ tracks: ["criminal"], side: "defendant" });
    expect(criminal.find((s) => s.id === "opinion")?.kind).toBeNull();
  });

  test("문서 단계의 서식은 모두 있는 서식이고, 문구에 단정 표현·숫자가 없다", () => {
    for (const tracks of [["civil"], ["criminal"], ["civil", "criminal"]] as const) {
      for (const side of ["plaintiff", "defendant"] as const) {
        for (const s of docSteps({ tracks: [...tracks], side })) {
          for (const k of [s.kind, ...(s.alts ?? [])]) {
            if (k) expect(DOCUMENT_KINDS).toContain(k);
          }
          expect(isAssertive(`${s.label} ${s.note}`)).toBe(false);
          expect(/[0-9]/.test(`${s.label} ${s.note}`)).toBe(false);
        }
      }
    }
  });

  test("증거 목록 글에는 종류와 설명만 들어간다", () => {
    expect(evidenceListText([])).toBe("");
    const t = evidenceListText([
      { kind: "메신저·문자 대화", note: "계약 종료 문자" },
      { kind: "사진", note: "" },
    ]);
    expect(t).toContain("1. 메신저·문자 대화 — 계약 종료 문자");
    expect(t).toContain("2. 사진");
  });
});

describe("시간축 배치 (timeline)", () => {
  const parties = SAMPLE_MATTER.parties;

  test("누가 한 일인지는 먼저 나오는 당사자의 자리로 정한다", () => {
    expect(actorOf("이서우가 김가람에게 문자를 보냄", parties, "claimant")).toBe("me");
    expect(actorOf("김가람이 전화를 받지 않음", parties, "claimant")).toBe("opponent");
    expect(actorOf("김가람이 전화를 받지 않음", parties, "respondent")).toBe("me");
    expect(actorOf("한빛공인중개사사무소가 알려 줌", parties, "claimant")).toBe("other");
    expect(actorOf("비가 옴", parties, "claimant")).toBe("none");
    expect(actorOf("김가람이 답함", parties, "unknown")).toBe("none");
  });

  test("큰 시간축(연·월) → 날짜 → 사건 순서로 놓이고 아래로만 내려간다", () => {
    const t = buildTimeline(SAMPLE_MATTER.facts, parties, "claimant", new Set(["sd2", "sd3"]));
    const periods = t.nodes.filter((n) => n.type === "period");
    expect(periods.map((p) => p.label)).toEqual([
      "2026년 3월",
      "2026년 9월",
      "2026년 10월",
      "2026년 11월",
    ]);
    expect(periods[0].type === "period" && periods[0].count).toBe(3);
    expect(t.nodes.filter((n) => n.type === "day")).toHaveLength(6);
    expect(t.nodes.filter((n) => n.type === "event")).toHaveLength(8);
    for (let i = 1; i < t.nodes.length; i++) {
      expect(t.nodes[i].y).toBeGreaterThan(t.nodes[i - 1].y);
    }
    expect(t.height).toBeGreaterThan(t.nodes.at(-1)!.y);
    expect(t.nodes.filter((n) => n.type === "event" && n.hasEvidence)).toHaveLength(2);
    expect(t.actors).toEqual(["me", "opponent", "other"]);
  });

  test("날짜를 알 수 없는 일은 맨 뒤 '날짜 미상'에 모은다", () => {
    const t = buildTimeline(
      [
        { id: "a", when: "작년 여름", what: "처음 만남", docId: null },
        { id: "b", when: "2026-01-02 14:30", what: "돈을 빌려줌", docId: null },
      ],
      [],
      "unknown",
    );
    expect(t.nodes[0]).toMatchObject({ type: "period", label: "2026년 1월" });
    expect(t.nodes.find((n) => n.type === "event")).toMatchObject({ time: "14:30" });
    expect(t.nodes.filter((n) => n.type === "period").at(-1)).toMatchObject({
      label: "날짜 미상",
    });
    expect(t.undated).toBe(1);
  });

  test("긴 글은 줄을 나누고 줄 수를 넘으면 줄인다", () => {
    const lines = wrapText("가나다라 ".repeat(40), 30, 4);
    expect(lines).toHaveLength(4);
    expect(lines.every((l) => l.length <= 30)).toBe(true);
    expect(lines[3].endsWith("…")).toBe(true);
    expect(wrapText("가".repeat(70), 30, 4).every((l) => l.length <= 30)).toBe(true);
  });
});

/** 압축(deflate)한 ZIP을 직접 만든다 — 윈도우 기본 압축처럼 UTF-8 표시가 없는 이름도 넣을 수 있게 */
function deflateZip(entries: { name: Uint8Array; data: Uint8Array; flags?: number }[]) {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const packed = new Uint8Array(deflateRawSync(e.data));
    const local = new Uint8Array(30 + e.name.length + packed.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(6, e.flags ?? 0, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc32(e.data), true);
    lv.setUint32(18, packed.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, e.name.length, true);
    local.set(e.name, 30);
    local.set(packed, 30 + e.name.length);
    const central = new Uint8Array(46 + e.name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(8, e.flags ?? 0, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc32(e.data), true);
    cv.setUint32(20, packed.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, e.name.length, true);
    cv.setUint32(42, offset, true);
    central.set(e.name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  return new Uint8Array(Buffer.concat([...locals, ...centrals, end]));
}

describe("파일 식별·압축 풀기 (files)", () => {
  const utf8 = (s: string) => new TextEncoder().encode(s);

  test("확장자가 아니라 파일 머리로 종류를 알아본다", () => {
    expect(identifyFile("a.txt", new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image");
    expect(identifyFile("사진", new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image");
    expect(identifyFile("x.bin", utf8("%PDF-1.7"))).toBe("pdf");
    const pk = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    expect(identifyFile("소장.hwpx", pk)).toBe("hwp");
    expect(identifyFile("답변.docx", pk)).toBe("word");
    expect(identifyFile("자료.pptx", pk)).toBe("slides");
    expect(identifyFile("내역.xlsx", pk)).toBe("sheet");
    expect(identifyFile("묶음.zip", pk)).toBe("zip");
    expect(identifyFile("문서.hwp", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toBe("hwp");
    expect(identifyFile("메모.txt", utf8("안녕하세요"))).toBe("text");
    expect(identifyFile("프로그램.exe", new Uint8Array([0x4d, 0x5a]))).toBe("unknown");
  });

  test("압축 안 구조를 읽고 파일을 푼다 (무압축·deflate)", async () => {
    const stored = zipStore([
      { name: "소장/소장.txt", data: "청구 취지" },
      { name: "증거/사진1.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]) },
      { name: "__MACOSX/._x", data: "x" },
      { name: "증거/.DS_Store", data: "x" },
    ]);
    const listed = listZip(stored);
    expect(listed.ok && listed.entries.map((e) => e.path)).toEqual([
      "소장/소장.txt",
      "증거/사진1.jpg",
    ]);
    if (!listed.ok) return;
    expect(new TextDecoder().decode((await readZipEntry(stored, listed.entries[0]))!)).toBe(
      "청구 취지",
    );
    expect(folderCounts(listed.entries.map((e) => e.path))).toEqual([
      { folder: "소장", count: 1 },
      { folder: "증거", count: 1 },
    ]);

    const body = utf8("가나다라마바사 ".repeat(200));
    const packed = deflateZip([{ name: utf8("메모.txt"), data: body, flags: 0x0800 }]);
    const l2 = listZip(packed);
    expect(l2.ok && l2.entries[0].size).toBe(body.length);
    if (l2.ok) expect([...(await readZipEntry(packed, l2.entries[0]))!]).toEqual([...body]);
  });

  test("윈도우 기본 압축의 한글 이름(UTF-8 표시 없음)도 읽는다", () => {
    // "소장.txt"의 EUC-KR 바이트
    const eucKr = new Uint8Array([0xbc, 0xd2, 0xc0, 0xe5, 0x2e, 0x74, 0x78, 0x74]);
    expect(decodeZipName(eucKr, false)).toBe("소장.txt");
    expect(decodeZipName(new TextEncoder().encode("소장.txt"), false)).toBe("소장.txt");
  });

  test("압축이 아니거나 암호가 걸렸거나 위쪽 경로를 가리키면 받지 않는다", () => {
    expect(listZip(new Uint8Array(40))).toEqual({ ok: false, error: "not_zip" });
    const locked = deflateZip([{ name: utf8("a.txt"), data: utf8("x"), flags: 0x0801 }]);
    expect(listZip(locked)).toEqual({ ok: false, error: "encrypted" });
    const escape = zipStore([{ name: "../밖.txt", data: "x" }]);
    const l = listZip(escape);
    expect(l.ok && l.entries).toEqual([]);
    expect(isJunkPath("폴더/")).toBe(true);
    expect(isJunkPath("a/Thumbs.db")).toBe(true);
  });
});

describe("문서 편집기 (editor)", () => {
  test("모든 서식이 빈칸째 문서로 불러와지고 'undefined'가 찍히지 않는다", () => {
    for (const kind of DOCUMENT_KINDS) {
      const doc = loadTemplate(kind);
      expect(doc.blocks.length).toBeGreaterThan(3);
      expect(doc.blocks.some((b) => b.kind === "title")).toBe(true);
      expect(doc.blocks.map((b) => b.text).join("\n")).not.toContain("undefined");
      expect(doc.prefilled).toBe(false);
    }
  });

  test("F-007 주민등록번호·생년월일·본인 입금 계좌 빈칸은 어느 서식에도 싣지 않는다", () => {
    let removed = 0;
    for (const kind of DOCUMENT_KINDS) {
      const doc = loadTemplate(kind);
      const text = doc.blocks.map((b) => b.text).join(" ");
      expect(text).not.toMatch(/주민등록번호|생년월일|입금은행|예금주/);
      if (doc.idBlankRemoved) removed += 1;
    }
    expect(removed).toBeGreaterThan(0);
    expect(loadTemplate("demand-letter").idBlankRemoved).toBe(false);
  });

  test("사실관계와 요구만 미리 넣는다 — 이름·주소 칸은 비워 둔다", () => {
    const prefill = prefillOf("demand-letter", SAMPLE_MATTER);
    expect(Object.keys(prefill).sort()).toEqual(["demand", "facts"]);
    expect(prefill.facts.split("\n")[0]).toBe(
      "2026-03-02 이서우가 김가람과 원룸 임대차계약을 맺음",
    );
    const doc = loadTemplate("demand-letter", prefill);
    expect(doc.prefilled).toBe(true);
    const text = doc.blocks.map((b) => b.text).join("\n");
    expect(text).toContain("2026-10-31 이서우가 이사하면서 열쇠를 돌려줌");
    expect(text).toContain("보내는 사람: \n");
    expect(prefillOf("complaint", SAMPLE_MATTER)).toHaveProperty("claimCause");
    expect(prefillOf("criminal-complaint", SAMPLE_MATTER)).toHaveProperty("damageDetail");
    expect(prefillOf("answer", SAMPLE_MATTER)).toEqual({});
    expect(prefillOf("demand-letter", null)).toEqual({});
  });

  test("사실관계 글은 한도를 넘기지 않는다", () => {
    const many: MatterData = {
      ...emptyMatter(),
      facts: Array.from({ length: 200 }, (_, i) => ({
        id: `f${i}`,
        when: "2026-01-01",
        what: "가".repeat(100),
        docId: null,
      })),
    };
    expect(factsText(many).length).toBeLessThanOrEqual(2_800);
  });

  test("줄 더하기·옮기기·내보낼 블록", () => {
    const doc = blankDoc("의견서");
    const first = doc.blocks[0].id;
    const added = insertAfter(doc.blocks, first, "heading");
    expect(added[1].kind).toBe("heading");
    expect(moveBlock(added, added[1].id, -1)[0].kind).toBe("heading");
    expect(moveBlock(added, first, -1)).toEqual(added);
    // 글이 없는 본문 줄은 빈 줄로 나간다
    expect(exportBlocks(doc.blocks)[2]).toEqual({ kind: "blank", text: "" });
    expect(exportBlocks(doc.blocks)[0]).toEqual({ kind: "title", text: "의견서" });
  });
});

describe("파워포인트 내보내기 (pptx)", () => {
  const doc = loadTemplate("demand-letter", prefillOf("demand-letter", SAMPLE_MATTER));
  const blocks = exportBlocks(doc.blocks);

  test("소제목마다 새 쪽, 긴 글은 쪽을 넘긴다", () => {
    const slides = toSlides(blocks, doc.title);
    expect(slides[0].title).toBe("내 용 증 명");
    expect(slides.map((s) => s.title)).toContain("가. 있었던 일");
    const long = toSlides(
      [
        { kind: "heading", text: "본문" },
        ...Array.from({ length: 30 }, (_, i) => ({ kind: "text" as const, text: `줄 ${i}` })),
      ],
      "문서",
    );
    expect(long.length).toBe(Math.ceil(30 / SLIDE_LINES));
    expect(long[1].title).toBe("본문 (이어서)");
    expect(long[2].title).toBe("본문 (이어서)");
    expect(toSlides([], "빈 문서")).toEqual([{ title: "빈 문서", lines: [] }]);
  });

  test("글자를 XML로 안전하게 싣는다", () => {
    expect(slideXml({ title: "A & B <c>", lines: [] })).toContain("A &amp; B &lt;c&gt;");
  });

  test("필요한 부품이 모두 든 ZIP이 나온다", async () => {
    const data = toPptx(blocks, { title: doc.title });
    const listed = listZip(data);
    expect(listed.ok).toBe(true);
    if (!listed.ok) return;
    const names = listed.entries.map((e) => e.path);
    // 점으로 시작하는 이름(_rels/.rels)은 목록에서 빠지므로(운영체제 숨김 파일 거르기) 바이트에서 직접 찾는다
    const raw = Buffer.from(data).toString("latin1");
    for (const need of [
      "[Content_Types].xml",
      "_rels/.rels",
      "ppt/presentation.xml",
      "ppt/_rels/presentation.xml.rels",
      "ppt/theme/theme1.xml",
      "ppt/slideMasters/slideMaster1.xml",
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      "ppt/slideLayouts/slideLayout1.xml",
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      "ppt/slides/slide1.xml",
      "ppt/slides/_rels/slide1.xml.rels",
    ]) {
      expect(raw).toContain(need);
    }
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length;
    const types = new TextDecoder().decode(
      (await readZipEntry(
        data,
        listed.entries.find((e) => e.path === "[Content_Types].xml")!,
      ))!,
    );
    expect(types.match(/presentationml\.slide\+xml/g)).toHaveLength(slides);
  });

  // 눈으로 확인할 파일 쓰기 (HZ_EXPORT_DIR이 있을 때만) — 화면의 내보내기와 같은 코드다
  test.skipIf(!process.env.HZ_EXPORT_DIR)("내보내기 파일을 폴더에 쓴다", async () => {
    const dir = process.env.HZ_EXPORT_DIR!;
    mkdirSync(dir, { recursive: true });
    const meta = { title: doc.title, basename: "리뉴얼_내용증명" };
    const fonts = async () => ({
      regular: new Uint8Array(readFileSync(join("public/fonts/NanumGothic-Regular.ttf"))),
    });
    for (const format of ["hwpx", "docx", "pdf"] as const) {
      const file = await buildFile(format, blocks, meta, fonts);
      writeFileSync(join(dir, file.filename), file.data);
    }
    writeFileSync(join(dir, "리뉴얼_내용증명.pptx"), toPptx(blocks, meta));
    // 소장 — 주민등록번호 칸을 뺀 모습을 확인한다
    const suit = loadTemplate("complaint", prefillOf("complaint", SAMPLE_MATTER));
    const suitMeta = { title: suit.title, basename: "리뉴얼_소장" };
    for (const format of ["hwpx", "docx", "pdf"] as const) {
      const file = await buildFile(format, exportBlocks(suit.blocks), suitMeta, fonts);
      writeFileSync(join(dir, file.filename), file.data);
    }
  });
});

describe("예시 자료 (sample)", () => {
  test("사건 자료 형식에 맞고 판정·단정 표현이 없다", () => {
    expect(MatterDataZ.safeParse(SAMPLE_MATTER).success).toBe(true);
    const words = [
      SAMPLE_NARRATIVE,
      SAMPLE_MATTER.summary,
      ...SAMPLE_MATTER.facts.map((f) => f.what),
      ...SAMPLE_MATTER.issues.map((i) => i.title),
      ...SAMPLE_PLAN.sides.flatMap((s) => [s.stance ?? "", ...s.actions]),
      ...(SAMPLE_PLAN.rebuttals ?? []).flatMap((r) => [r.point, r.reply]),
      ...SAMPLE_PLAN.prep.flatMap((p) => [p.item, p.why]),
    ];
    for (const w of words) {
      expect(isAssertive(w), w).toBe(false);
      expect(/유리|불리|승소|패소|승산|확률|가능성/.test(w), w).toBe(false);
    }
  });

  test("예시의 일은 모두 자료에 이어져 있다", () => {
    const docs = new Set(SAMPLE_MATTER.docs.map((d) => d.id));
    for (const f of SAMPLE_MATTER.facts) expect(docs.has(f.docId ?? "")).toBe(true);
    const parties = new Set(SAMPLE_MATTER.parties.map((p) => p.id));
    for (const r of SAMPLE_MATTER.relations) {
      expect(parties.has(r.from) && parties.has(r.to)).toBe(true);
    }
  });
});

describe("예시 사건 10건 (examples)", () => {
  const strings = (v: unknown): string[] =>
    typeof v === "string"
      ? [v]
      : Array.isArray(v)
        ? v.flatMap(strings)
        : v && typeof v === "object"
          ? Object.values(v).flatMap(strings)
          : [];

  test("10건이고 대표 두 건(중고거래 사기·사이버 명예훼손)이 맨 앞이다", () => {
    expect(RENEWAL_EXAMPLES).toHaveLength(10);
    expect(RENEWAL_EXAMPLES.slice(0, 2).map((e) => e.id)).toEqual([
      "used-fraud",
      "cyber-defamation",
    ]);
    expect(RENEWAL_EXAMPLES.filter((e) => e.featured)).toHaveLength(2);
    expect(new Set(RENEWAL_EXAMPLES.map((e) => e.id)).size).toBe(10);
  });

  test("민사·형사·둘 다, 원고·피고가 고루 들어 있다", () => {
    const combos = new Set(
      RENEWAL_EXAMPLES.map((e) => `${e.setup.tracks.join("+")}/${e.setup.side}`),
    );
    for (const c of [
      "civil/plaintiff",
      "civil/defendant",
      "criminal/plaintiff",
      "criminal/defendant",
      "civil+criminal/plaintiff",
      "civil+criminal/defendant",
    ]) {
      expect(combos.has(c), c).toBe(true);
    }
  });

  test("사건 자료 형식에 맞고, 일·요구·관계가 자료와 당사자에 이어져 있다", () => {
    for (const ex of RENEWAL_EXAMPLES) {
      expect(MatterDataZ.safeParse(ex.data).success, ex.id).toBe(true);
      expect(ex.data.mySide).toBe(ex.setup.side === "plaintiff" ? "claimant" : "respondent");
      const docs = new Set(ex.data.docs.map((d) => d.id));
      for (const f of ex.data.facts)
        expect(docs.has(f.docId ?? ""), `${ex.id} ${f.what}`).toBe(true);
      for (const d of ex.data.demands) expect(docs.has(d.docId ?? ""), ex.id).toBe(true);
      const parties = new Set(ex.data.parties.map((p) => p.id));
      for (const r of ex.data.relations) {
        expect(parties.has(r.from) && parties.has(r.to), ex.id).toBe(true);
      }
      expect(ex.data.facts.length).toBeGreaterThanOrEqual(6);
      expect(ex.data.issues.length).toBeGreaterThanOrEqual(2);
      for (const r of ex.plan.rebuttals ?? []) {
        expect(r.issue >= 1 && r.issue <= ex.data.issues.length, ex.id).toBe(true);
      }
      for (const d of ex.plan.docs ?? []) expect(Object.hasOwn(PLAN_DOCS, d.kind)).toBe(true);
      // 예시는 AI 정리가 아니다 — 확인되지 않은 인용을 싣지 않는다 (절대 규칙 1)
      expect(ex.data.clauses).toHaveLength(0);
      expect(ex.data.issues.every((i) => !i.byAi && i.points.length === 0)).toBe(true);
      expect(docSteps(ex.setup).length).toBeGreaterThan(0);
    }
  });

  test("판정·단정 표현, 조문·사건번호, 개인정보 꼴이 없다 (절대 규칙 1·2·4)", () => {
    for (const ex of RENEWAL_EXAMPLES) {
      const words = [ex.label, ex.blurb, ...strings(ex.data), ...strings(ex.plan)];
      for (const w of words) {
        expect(isAssertive(w), `${ex.id}: ${w}`).toBe(false);
        expect(LEANING.test(w), `${ex.id}: ${w}`).toBe(false);
        expect(
          /유리|불리|승소|패소|승산|확률|가능성|기각|책임이\s*(크|작|있|없)|성립(한다|하지|될|되지)/.test(
            w,
          ),
          `${ex.id}: ${w}`,
        ).toBe(false);
        expect(
          /제\s?\d+\s?조|\d{2,4}[가-힣]{1,2}\d{2,}|대법원|판결/.test(w),
          `${ex.id}: ${w}`,
        ).toBe(false);
        // 지어낸 이름은 예시에 그대로 둔다 — 연락처·등록번호·계좌·주소 꼴만 막는다
        expect(
          scanInput(w).findings.filter((f) => f.type !== "name"),
          `${ex.id}: ${w}`,
        ).toHaveLength(0);
      }
    }
  });
});

describe("받은 서류 위의 쟁점 표시 (marks)", () => {
  test("글을 표시한 구절과 나머지로 나누고, 없는 구절·겹치는 구절은 버린다", () => {
    const parts = splitByMarks("가나다라마바사", [
      { quote: "다라", issue: 2 },
      { quote: "없음", issue: 1 },
      { quote: "라마", issue: 3 },
      { quote: "사", issue: 1 },
    ]);
    expect(parts).toEqual([
      { text: "가나", issue: null },
      { text: "다라", issue: 2 },
      { text: "마바", issue: null },
      { text: "사", issue: 1 },
    ]);
    expect(parts.map((p) => p.text).join("")).toBe("가나다라마바사");
    expect(splitByMarks("가나", [])).toEqual([{ text: "가나", issue: null }]);
  });

  test("피고 쪽 예시는 모두 받은 서류에 쟁점 표시가 있고, 구절은 서류 글에 그대로 있다", () => {
    for (const ex of RENEWAL_EXAMPLES) {
      if (ex.setup.side === "defendant") expect(ex.marks.length, ex.id).toBeGreaterThanOrEqual(2);
      for (const m of ex.marks) {
        const doc = ex.data.docs.find((d) => d.id === m.docId);
        expect(doc?.body?.includes(m.quote), `${ex.id}: ${m.quote}`).toBe(true);
        expect(m.issue >= 1 && m.issue <= ex.data.issues.length, ex.id).toBe(true);
      }
    }
  });
});

describe("정리판과 쟁점 번호 맞추기 (plan-fit)", () => {
  const ids = (...xs: string[]) => xs.map((id) => ({ id }));

  test("F-016 정리판을 받을 때의 쟁점이 같은 자리에 있으면 맞는다 — 뒤에 더한 쟁점은 번호를 바꾸지 않는다", () => {
    const key = planKey(ids("a", "b", "c"));
    expect(key).toEqual(["a", "b", "c"]);
    expect(planFits(key, ids("a", "b", "c"))).toBe(true);
    expect(planFits(key, ids("a", "b", "c", "d"))).toBe(true);
  });

  test("F-016 쟁점을 다시 정리했거나 지웠거나 순서를 바꿨으면 맞지 않는다", () => {
    const key = ["a", "b", "c"];
    expect(planFits(key, ids("x", "y", "z"))).toBe(false);
    expect(planFits(key, ids("a", "c"))).toBe(false);
    expect(planFits(key, ids("b", "a", "c"))).toBe(false);
    expect(planFits(key, ids("d", "a", "b", "c"))).toBe(false);
    expect(planFits(key, [])).toBe(false);
    expect(planFits([], ids("a"))).toBe(false);
  });

  test("F-016 번호표 없는 옛 기록은 이 기기에서 만진 뒤 계정의 사건이 바뀌었으면 맞지 않는다", () => {
    const local = "2026-12-03T10:00:00.000Z";
    expect(legacyPlanFits(local, "2026-12-03T10:00:02.000Z")).toBe(true);
    expect(legacyPlanFits(local, "2026-12-03T09:00:00.000Z")).toBe(true);
    expect(
      legacyPlanFits(local, new Date(Date.parse(local) + LEGACY_SLACK_MS + 1).toISOString()),
    ).toBe(false);
    expect(legacyPlanFits("", "2026-12-03T10:00:00.000Z")).toBe(false);
    expect(legacyPlanFits(local, "알 수 없음")).toBe(false);
  });
});
