// 블록 → 파워포인트(.pptx, PresentationML) — 의존성 없이 직접 만든다 (리뉴얼 화면, 2026-12-03 사용자 요청).
// 문서(DOCX·HWPX·PDF)와 같은 블록을 쪽으로 나눠 담는다: 제목 쪽 한 장 + 소제목마다 새 쪽, 글이 길면 쪽을 넘긴다.
// 브라우저 안에서만 만들어 내려받는다 — 문서 내용을 서버로 보내지 않는다.
import type { Block } from "@/lib/documents/fill";
import { xmlEscape } from "@/lib/documents/export/docx";
import { zipStore, type ZipEntry } from "@/lib/documents/export/zip";

export const PPTX_MIME =
  "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export type Slide = { title: string; lines: { text: string; align: "l" | "ctr" | "r" }[] };

/** 한 쪽에 담는 줄 수 (긴 문단은 글자 수로 줄 수를 어림한다) */
export const SLIDE_LINES = 11;
const CHARS_PER_LINE = 44;
const MORE = " (이어서)";
const weightOf = (text: string) => Math.max(1, Math.ceil(text.length / CHARS_PER_LINE));

const continued = (title: string) => (title.endsWith(MORE) ? title : `${title}${MORE}`);

/** 블록을 쪽으로 나눈다 */
export function toSlides(blocks: readonly Block[], docTitle: string): Slide[] {
  const slides: Slide[] = [];
  let used = 0;
  const open = (title: string) => {
    slides.push({ title, lines: [] });
    used = 0;
  };
  for (const b of blocks) {
    if (b.kind === "title") {
      open(b.text || docTitle);
      continue;
    }
    if (b.kind === "heading") {
      open(b.text);
      continue;
    }
    if (b.kind === "blank") continue;
    // 문단 안 줄바꿈은 줄마다 따로 담는다
    for (const text of b.text.split("\n")) {
      if (!text.trim()) continue;
      const w = weightOf(text);
      const last = slides.at(-1);
      if (!last) open(docTitle);
      else if (used + w > SLIDE_LINES && used > 0) open(continued(last.title));
      slides.at(-1)!.lines.push({
        text,
        align: b.kind === "center" ? "ctr" : b.kind === "right" ? "r" : "l",
      });
      used += w;
    }
  }
  if (slides.length === 0) slides.push({ title: docTitle, lines: [] });
  return slides;
}

const XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`;
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (items: { id: string; type: string; target: string }[]) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  items
    .map((i) => `<Relationship Id="${i.id}" Type="${REL}/${i.type}" Target="${i.target}"/>`)
    .join("") +
  `</Relationships>`;

// 16:9 (EMU)
const CX = 12_192_000;
const CY = 6_858_000;
const FONT = '<a:latin typeface="Malgun Gothic"/><a:ea typeface="맑은 고딕"/>';

const EMPTY_TREE =
  `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;

function textBox(
  id: number,
  name: string,
  box: { x: number; y: number; cx: number; cy: number },
  paras: string,
): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`
  );
}

const para = (text: string, o: { size: number; bold?: boolean; align?: string }) =>
  `<a:p><a:pPr algn="${o.align ?? "l"}"/><a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${o.size}"${
    o.bold ? ' b="1"' : ""
  } dirty="0">${FONT}</a:rPr><a:t>${xmlEscape(text)}</a:t></a:r></a:p>`;

export function slideXml(s: Slide): string {
  const body =
    s.lines.length > 0
      ? s.lines.map((l) => para(l.text, { size: 1600, align: l.align })).join("")
      : `<a:p><a:endParaRPr lang="ko-KR" sz="1600"/></a:p>`;
  return (
    `${XML}<p:sld ${NS}><p:cSld>${EMPTY_TREE}` +
    textBox(
      2,
      "제목",
      { x: 609_600, y: 381_000, cx: CX - 1_219_200, cy: 914_400 },
      para(s.title, { size: 2800, bold: true }),
    ) +
    textBox(3, "본문", { x: 609_600, y: 1_447_800, cx: CX - 1_219_200, cy: CY - 1_905_000 }, body) +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  );
}

const LAYOUT =
  `${XML}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="빈 화면">${EMPTY_TREE}</p:spTree></p:cSld>` +
  `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;

const MASTER =
  `${XML}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${EMPTY_TREE}</p:spTree></p:cSld>` +
  `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
  `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`;

const solid = (v: string) => `<a:solidFill><a:schemeClr val="${v}"/></a:solidFill>`;
const line = (w: number) =>
  `<a:ln w="${w}" cap="flat" cmpd="sng" algn="ctr">${solid("phClr")}<a:prstDash val="solid"/></a:ln>`;
const EFFECT = `<a:effectStyle><a:effectLst/></a:effectStyle>`;
const color = (name: string, hex: string) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
const THEME =
  `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="햄찌법원"><a:themeElements>` +
  `<a:clrScheme name="햄찌법원">` +
  `<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>` +
  color("dk2", "1A2233") +
  color("lt2", "F4EEE1") +
  color("accent1", "A9873C") +
  color("accent2", "6F8A4E") +
  color("accent3", "E9A94B") +
  color("accent4", "5A6272") +
  color("accent5", "8A6A24") +
  color("accent6", "3D5A40") +
  color("hlink", "8A6A24") +
  color("folHlink", "5A6272") +
  `</a:clrScheme>` +
  `<a:fontScheme name="햄찌법원"><a:majorFont><a:latin typeface="Malgun Gothic"/><a:ea typeface="맑은 고딕"/><a:cs typeface=""/></a:majorFont>` +
  `<a:minorFont><a:latin typeface="Malgun Gothic"/><a:ea typeface="맑은 고딕"/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
  `<a:fmtScheme name="햄찌법원"><a:fillStyleLst>${solid("phClr")}${solid("phClr")}${solid("phClr")}</a:fillStyleLst>` +
  `<a:lnStyleLst>${line(6350)}${line(12700)}${line(19050)}</a:lnStyleLst>` +
  `<a:effectStyleLst>${EFFECT}${EFFECT}${EFFECT}</a:effectStyleLst>` +
  `<a:bgFillStyleLst>${solid("phClr")}${solid("phClr")}${solid("phClr")}</a:bgFillStyleLst></a:fmtScheme>` +
  `</a:themeElements></a:theme>`;

const CT = "application/vnd.openxmlformats-officedocument";

/** 블록 → .pptx 바이트 */
export function toPptx(blocks: readonly Block[], meta: { title: string }): Uint8Array {
  const slides = toSlides(blocks, meta.title);
  const contentTypes =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/ppt/presentation.xml" ContentType="${CT}.presentationml.presentation.main+xml"/>` +
    `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="${CT}.presentationml.slideMaster+xml"/>` +
    `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="${CT}.presentationml.slideLayout+xml"/>` +
    `<Override PartName="/ppt/theme/theme1.xml" ContentType="${CT}.theme+xml"/>` +
    slides
      .map(
        (_, i) =>
          `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="${CT}.presentationml.slide+xml"/>`,
      )
      .join("") +
    `</Types>`;
  const presentation =
    `${XML}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join("")}</p:sldIdLst>` +
    `<p:sldSz cx="${CX}" cy="${CY}"/><p:notesSz cx="${CY}" cy="${CX}"/></p:presentation>`;
  const entries: ZipEntry[] = [
    { name: "[Content_Types].xml", data: contentTypes },
    {
      name: "_rels/.rels",
      data: rels([{ id: "rId1", type: "officeDocument", target: "ppt/presentation.xml" }]),
    },
    { name: "ppt/presentation.xml", data: presentation },
    {
      name: "ppt/_rels/presentation.xml.rels",
      data: rels([
        { id: "rId1", type: "slideMaster", target: "slideMasters/slideMaster1.xml" },
        { id: "rId2", type: "theme", target: "theme/theme1.xml" },
        ...slides.map((_, i) => ({
          id: `rId${i + 3}`,
          type: "slide",
          target: `slides/slide${i + 1}.xml`,
        })),
      ]),
    },
    { name: "ppt/theme/theme1.xml", data: THEME },
    { name: "ppt/slideMasters/slideMaster1.xml", data: MASTER },
    {
      name: "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      data: rels([
        { id: "rId1", type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" },
        { id: "rId2", type: "theme", target: "../theme/theme1.xml" },
      ]),
    },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: LAYOUT },
    {
      name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      data: rels([{ id: "rId1", type: "slideMaster", target: "../slideMasters/slideMaster1.xml" }]),
    },
  ];
  slides.forEach((s, i) => {
    entries.push({ name: `ppt/slides/slide${i + 1}.xml`, data: slideXml(s) });
    entries.push({
      name: `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      data: rels([{ id: "rId1", type: "slideLayout", target: "../slideLayouts/slideLayout1.xml" }]),
    });
  });
  return zipStore(entries);
}
