// 리뉴얼 화면의 시간축 그림 배치 (2026-12-03 사용자 결정) — 순수 계산. 모델을 부르지 않는다.
// 사실관계(사건 자료의 facts)를 목록 대신 동그라미로 보인다:
//   큰 시간축(연·월) = 중간 크기 동그라미, 작은 시간축(날짜) = 작은 고리, 사건 = 작은 색 동그라미.
// 색은 그 일에 먼저 나오는 당사자의 자리(내 쪽·상대 쪽·그 밖)로만 나눈다 — 옳고 그름이 아니라 누가 한 일인지다 (절대 규칙 2).
// 그림은 원래 크기(px)로 그리고 ZoomPane 안에서 끌어 보고 확대한다 (DEC-068).
import {
  sortFacts,
  sortKeyOf,
  type MatterFact,
  type MatterParty,
  type MySide,
} from "@/lib/matters/model";

export type Actor = "me" | "opponent" | "other" | "none";
export const ACTOR_LABEL: Record<Actor, string> = {
  me: "내 쪽이 한 일",
  opponent: "상대 쪽이 한 일",
  other: "그 밖의 사람·기관",
  none: "주체를 알 수 없는 일",
};
/** 색은 속성 값으로 적는다 (브랜드 색: 잉크·골드·세이지·회색) */
export const ACTOR_COLOR: Record<Actor, string> = {
  me: "#1a2233",
  opponent: "#a9873c",
  other: "#6f8a4e",
  none: "#9aa0ab",
};

/** 그 일에 가장 먼저 나오는 당사자의 자리. 이름이 두 글자보다 짧으면 보지 않는다 */
export function actorOf(what: string, parties: readonly MatterParty[], mySide: MySide): Actor {
  let best: { at: number; party: MatterParty } | null = null;
  for (const p of parties) {
    const name = p.name.trim();
    if (name.length < 2) continue;
    const at = what.indexOf(name);
    if (at >= 0 && (!best || at < best.at)) best = { at, party: p };
  }
  if (!best) return "none";
  const side = best.party.side;
  if (side === "other" || mySide === "unknown") return side === "other" ? "other" : "none";
  return side === mySide ? "me" : "opponent";
}

/** 한 줄 글자 수에 맞춰 나눈다 (한글 기준, 낱말을 가능한 한 지킨다) */
export function wrapText(text: string, perLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  const push = () => {
    if (line) lines.push(line);
    line = "";
  };
  for (let w of words) {
    while (w.length > perLine) {
      const room = perLine - line.length - (line ? 1 : 0);
      if (room <= 2) {
        push();
        continue;
      }
      line = line ? `${line} ${w.slice(0, room)}` : w.slice(0, room);
      w = w.slice(room);
      push();
    }
    if (!w) continue;
    if (line && line.length + 1 + w.length > perLine) push();
    line = line ? `${line} ${w}` : w;
  }
  push();
  if (lines.length <= maxLines) return lines;
  const cut = lines.slice(0, maxLines);
  cut[maxLines - 1] = `${cut[maxLines - 1].slice(0, perLine - 1)}…`;
  return cut;
}

export type TimelineNode =
  | { type: "period"; y: number; label: string; count: number }
  | { type: "day"; y: number; label: string }
  | {
      type: "event";
      y: number;
      id: string;
      actor: Actor;
      lines: string[];
      /** 날짜 뒤에 적힌 시각·덧말 (있을 때만) */
      time: string;
      hasEvidence: boolean;
    };

export const TL = {
  width: 760,
  /** 줄기의 x 자리 */
  spine: 150,
  periodR: 22,
  dayR: 9,
  eventR: 7,
  lineH: 22,
  perLine: 30,
  maxLines: 4,
  gapPeriod: 44,
  gapDay: 26,
  gapEvent: 20,
  padTop: 40,
  padBottom: 40,
} as const;

export type Timeline = {
  width: number;
  height: number;
  nodes: TimelineNode[];
  /** 그림에 쓰인 주체 (범례용, 순서 고정) */
  actors: Actor[];
  /** 날짜를 알 수 없어 맨 뒤에 모은 일의 수 */
  undated: number;
};

const UNDATED = "날짜 미상";

/** "2026-03-05T14:30" → 큰 시간축 "2026년 3월", 작은 시간축 "5일" */
function split(when: string): { period: string; day: string; time: string } {
  const key = sortKeyOf(when);
  if (!key) return { period: UNDATED, day: when.trim(), time: "" };
  const [date, clock] = key.split("T");
  const [y, m, d] = date.split("-").map(Number);
  return { period: `${y}년 ${m}월`, day: `${d}일`, time: clock === "00:00" ? "" : clock };
}

/**
 * 사실관계를 시간순으로 놓는다. evidenceDocIds = 증거가 붙은 서류의 id (그 서류에서 나온 일에 테두리 표시).
 */
export function buildTimeline(
  facts: readonly MatterFact[],
  parties: readonly MatterParty[],
  mySide: MySide,
  evidenceDocIds: ReadonlySet<string> = new Set(),
): Timeline {
  const nodes: TimelineNode[] = [];
  const used = new Set<Actor>();
  let y: number = TL.padTop;
  let period = "";
  let day = "";
  let undated = 0;
  const periodIndex = new Map<string, number>();
  for (const f of sortFacts([...facts])) {
    const at = split(f.when);
    if (at.period !== period) {
      y += nodes.length > 0 ? TL.gapPeriod : 0;
      y += TL.periodR;
      periodIndex.set(at.period, nodes.length);
      nodes.push({ type: "period", y, label: at.period, count: 0 });
      y += TL.periodR;
      period = at.period;
      day = "";
    }
    const head = nodes[periodIndex.get(at.period)!];
    if (head.type === "period") head.count += 1;
    if (at.period === UNDATED) undated += 1;
    if (at.day && at.day !== day) {
      y += TL.gapDay + TL.dayR;
      nodes.push({ type: "day", y, label: at.day });
      y += TL.dayR;
      day = at.day;
    }
    const lines = wrapText(f.what, TL.perLine, TL.maxLines);
    const actor = actorOf(f.what, parties, mySide);
    used.add(actor);
    y += TL.gapEvent + TL.lineH / 2;
    nodes.push({
      type: "event",
      y,
      id: f.id,
      actor,
      lines,
      time: at.time,
      hasEvidence: f.docId !== null && evidenceDocIds.has(f.docId),
    });
    y += Math.max(1, lines.length) * TL.lineH - TL.lineH / 2;
  }
  return {
    width: TL.width,
    height: Math.max(y + TL.padBottom, 160),
    nodes,
    actors: (["me", "opponent", "other", "none"] as const).filter((a) => used.has(a)),
    undated,
  };
}
