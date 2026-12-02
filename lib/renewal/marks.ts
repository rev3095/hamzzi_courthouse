// 받은 서류 위의 쟁점 표시 (2026-12-03 사용자 결정) — 순수 규칙. 모델을 부르지 않는다.
// 서류 글의 구절(quote)을 쟁점 번호(1부터)에 잇는다. 구절은 서류 글에 그대로 있는 것만 표시한다.

export type DocMark = { docId: string; quote: string; issue: number };
export type DocPart = { text: string; issue: number | null };

/**
 * 서류 글을 표시한 구절과 그 밖의 글로 나눈다. 글에 없는 구절·겹치는 구절은 버리고,
 * 같은 구절이 여러 번 나오면 처음 것만 표시한다.
 */
export function splitByMarks(body: string, marks: readonly Pick<DocMark, "quote" | "issue">[]) {
  const found = marks
    .map((m) => ({ at: m.quote ? body.indexOf(m.quote) : -1, quote: m.quote, issue: m.issue }))
    .filter((m) => m.at >= 0)
    .sort((a, b) => a.at - b.at);
  const parts: DocPart[] = [];
  let pos = 0;
  for (const m of found) {
    if (m.at < pos) continue;
    if (m.at > pos) parts.push({ text: body.slice(pos, m.at), issue: null });
    parts.push({ text: m.quote, issue: m.issue });
    pos = m.at + m.quote.length;
  }
  if (pos < body.length) parts.push({ text: body.slice(pos), issue: null });
  return parts;
}
