"use client";
// 리뉴얼 화면의 시간축 그림 (2026-12-03 사용자 결정): 목록 대신 동그라미로 본다.
// 큰 시간축(연·월) = 중간 동그라미, 작은 시간축(날짜) = 작은 고리, 사건 = 작은 색 동그라미(누가 한 일인지로 색을 나눈다).
// 배치는 lib/renewal/timeline.ts의 순수 계산이고, 그림은 원래 크기로 그려 ZoomPane 안에서 끌어 보고 확대한다 (DEC-068).
// 색은 속성 값으로 적는다. 옳고 그름·유불리를 색으로 나타내지 않는다 (절대 규칙 2).
import type { MatterFact, MatterParty, MySide } from "@/lib/matters/model";
import { ACTOR_COLOR, ACTOR_LABEL, TL, buildTimeline } from "@/lib/renewal/timeline";
import { ZoomPane } from "../result/ZoomPane";

const INK = "#1a2233";
const MUTED = "#5a6272";
const LINE = "#d9d3c4";
const GOLD = "#a9873c";
const CREAM = "#f4eee1";

export function TimelineChart({
  facts,
  parties,
  mySide,
  evidenceDocIds,
}: {
  facts: MatterFact[];
  parties: MatterParty[];
  mySide: MySide;
  evidenceDocIds: ReadonlySet<string>;
}) {
  const t = buildTimeline(facts, parties, mySide, evidenceDocIds);
  if (t.nodes.length === 0) {
    return (
      <p className="rounded-card border-line text-muted border border-dashed bg-white px-4 py-8 text-center text-[15px]">
        아직 정리된 일이 없어요.
      </p>
    );
  }
  const hasEvidence = t.nodes.some((n) => n.type === "event" && n.hasEvidence);
  const first = t.nodes[0].y;
  const last = t.nodes.at(-1)!.y;
  const textX = TL.spine + 30;
  return (
    <div>
      <ul className="text-ink mb-3 flex flex-wrap gap-x-4 gap-y-2 text-[13px]" aria-label="색 설명">
        <li className="flex items-center gap-1.5">
          <span className="border-gold bg-cream inline-block size-[18px] rounded-full border-2" />
          연·월
        </li>
        <li className="flex items-center gap-1.5">
          <span className="border-ink inline-block size-3 rounded-full border-2 bg-white" />
          날짜
        </li>
        {t.actors.map((a) => (
          <li key={a} className="flex items-center gap-1.5">
            <span
              className="inline-block size-3 rounded-full"
              style={{ backgroundColor: ACTOR_COLOR[a] }}
            />
            {ACTOR_LABEL[a]}
          </li>
        ))}
        {hasEvidence && (
          <li className="flex items-center gap-1.5">
            <span className="border-fur inline-block size-[14px] rounded-full border-2 bg-white" />
            증거가 붙은 일
          </li>
        )}
      </ul>
      <ZoomPane width={t.width} height={t.height} label="사실관계 시간축">
        <svg
          width={t.width}
          height={t.height}
          viewBox={`0 0 ${t.width} ${t.height}`}
          role="img"
          aria-label="사실관계를 시간순으로 놓은 그림"
          fontFamily="Pretendard, 'Noto Sans KR', sans-serif"
        >
          <rect width={t.width} height={t.height} fill="#ffffff" />
          <line x1={TL.spine} y1={first} x2={TL.spine} y2={last} stroke={LINE} strokeWidth={3} />
          {t.nodes.map((n, i) => {
            if (n.type === "period") {
              return (
                <g key={i}>
                  <circle
                    cx={TL.spine}
                    cy={n.y}
                    r={TL.periodR}
                    fill={CREAM}
                    stroke={GOLD}
                    strokeWidth={3}
                  />
                  <text
                    x={TL.spine}
                    y={n.y + 5}
                    textAnchor="middle"
                    fontSize={14}
                    fontWeight={800}
                    fill={INK}
                  >
                    {n.count}
                  </text>
                  <text
                    x={TL.spine - TL.periodR - 14}
                    y={n.y + 6}
                    textAnchor="end"
                    fontSize={17}
                    fontWeight={800}
                    fill={INK}
                  >
                    {n.label}
                  </text>
                </g>
              );
            }
            if (n.type === "day") {
              return (
                <g key={i}>
                  <circle
                    cx={TL.spine}
                    cy={n.y}
                    r={TL.dayR}
                    fill="#ffffff"
                    stroke={INK}
                    strokeWidth={2.5}
                  />
                  <text
                    x={TL.spine - TL.dayR - 14}
                    y={n.y + 5}
                    textAnchor="end"
                    fontSize={14}
                    fontWeight={700}
                    fill={MUTED}
                  >
                    {n.label.length > 9 ? `${n.label.slice(0, 8)}…` : n.label}
                  </text>
                </g>
              );
            }
            return (
              <g key={i}>
                <line
                  x1={TL.spine}
                  y1={n.y}
                  x2={textX - 8}
                  y2={n.y}
                  stroke={LINE}
                  strokeWidth={1.5}
                />
                {n.hasEvidence && (
                  <circle
                    cx={TL.spine}
                    cy={n.y}
                    r={TL.eventR + 4}
                    fill="#ffffff"
                    stroke="#e9a94b"
                    strokeWidth={2}
                  />
                )}
                <circle cx={TL.spine} cy={n.y} r={TL.eventR} fill={ACTOR_COLOR[n.actor]} />
                {n.lines.map((line, k) => (
                  <text key={k} x={textX} y={n.y + 5 + k * TL.lineH} fontSize={15} fill={INK}>
                    {k === 0 && n.time ? `${n.time} · ${line}` : line}
                  </text>
                ))}
              </g>
            );
          })}
        </svg>
      </ZoomPane>
      {t.undated > 0 && (
        <p className="text-muted mt-2 text-[13px]">
          날짜를 알 수 없는 일은 맨 아래 &lsquo;날짜 미상&rsquo;에 모았어요.
        </p>
      )}
    </div>
  );
}
