// 리뉴얼 화면(베타) 흐름의 Claude 실호출 시험 — **유료**. 사용자 허락을 받은 뒤 한 번만 돌린다 (절대 규칙 8).
// 실행 (작업 폴더에 .env.local이 없으면 HZ_ENV_FILE로 그 파일 위치를 알려 준다):
//   ALLOW_PAID_API=1 RENEWAL_LIVE=1 pnpm exec vitest run -c vitest.live.config.ts tests/live/renewal-flow.live.test.ts
// 화면이 부르는 것과 같은 함수를 같은 설정으로 부른다 (모두 Haiku):
//   ① 원고: 길게 적은 사연(글) → 사건 판독(readMatterDocs) → 시간축 배치
//   ② 피고: 받은 소장(글) → 사건 판독 → 쟁점 정리(organizeIssues, 단계 light + 사건 정리판)
// 상한 합계 약 $0.045 (판독 $0.015 × 2 + 쟁점 정리 light 긴 질문 $0.01 + 구조화). 사연·소장은 직접 쓴 가상 글이다.
// 결과는 화면에만 찍는다 — 파일로 남기지 않는다.
import { describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const on = !!process.env.ANTHROPIC_API_KEY && process.env.RENEWAL_LIVE === "1";

const NARRATIVE = [
  "저는 이서우이고 원룸에 세 들어 살던 사람입니다. 집주인은 김가람이고, 계약은 한빛공인중개사사무소에서 했습니다.",
  "2026년 3월 2일 김가람과 임대차계약을 맺고 그날 보증금을 김가람 계좌로 보냈습니다. 3월 5일에 입주했습니다.",
  "살다 보니 직장이 바뀌어서 2026년 9월 14일에 계약을 끝내겠다고 문자로 알렸고, 김가람은 알겠다고만 답했습니다.",
  "2026년 10월 31일에 이사하면서 열쇠를 돌려줬는데, 김가람은 새 세입자가 구해지면 보증금을 주겠다고 했습니다.",
  "11월 10일에 다시 전화했지만 받지 않았고, 11월 12일에 한빛공인중개사사무소에 물어보니 새 세입자가 아직 없다고 했습니다.",
  "저는 보증금을 돌려받고 싶습니다.",
].join("\n");

const RECEIVED_COMPLAINT = [
  "소 장",
  "원고 박하늘 / 피고 정다온",
  "대여금 청구의 소",
  "청구취지: 피고는 원고에게 빌려 간 돈과 이에 대하여 소장 부본 송달 다음 날부터 다 갚는 날까지 법에서 정한 이율로 계산한 돈을 지급하라.",
  "청구원인:",
  "1. 원고는 2025년 4월 10일 피고에게 사업 자금으로 돈을 빌려주었고, 피고는 2025년 10월 10일까지 갚기로 하였다.",
  "2. 원고는 같은 날 피고 명의 계좌로 돈을 이체하였다(갑 제1호증 이체확인증).",
  "3. 피고는 2025년 12월 1일 일부만 갚았을 뿐 나머지를 갚지 않고 있다.",
  "4. 원고는 2026년 2월 3일 내용증명으로 갚을 것을 요구하였으나 피고는 답하지 않았다(갑 제2호증 내용증명).",
  "입증방법: 갑 제1호증 이체확인증, 갑 제2호증 내용증명",
].join("\n");

const summary = (reading: {
  facts: { when: string; what: string }[];
  parties: { name: string; side: string }[];
  relations: unknown[];
  demands: unknown[];
  doc: { type: string };
}) => ({
  docType: reading.doc.type,
  facts: reading.facts.length,
  dated: reading.facts.filter((f) => /\d{4}/.test(f.when)).length,
  parties: reading.parties.map((p) => p.side),
  relations: reading.relations.length,
  demands: reading.demands.length,
});

describe.skipIf(!on)("리뉴얼 흐름 실호출 (Haiku, 유료)", () => {
  test("원고: 사연을 읽어 사실관계·인물로 나누고 시간축에 놓는다", async () => {
    const { readMatterDocs, MATTER_MODEL } = await import("@/lib/ai/matter");
    const { buildTimeline } = await import("@/lib/renewal/timeline");
    const started = Date.now();
    const out = await readMatterDocs({
      images: [],
      texts: [{ name: "문서.txt", text: NARRATIVE }],
    });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const r = out.reading;
    const parties = r.parties.map((p, i) => ({ id: `p${i}`, ...p }));
    const timeline = buildTimeline(
      r.facts.map((f, i) => ({ id: `f${i}`, ...f, docId: null })),
      parties,
      "claimant",
    );
    console.log(
      JSON.stringify(
        {
          step: "plaintiff-read",
          model: MATTER_MODEL,
          seconds: Math.round((Date.now() - started) / 1000),
          costUsd: Number(out.costUsd.toFixed(4)),
          ...summary(r),
          periods: timeline.nodes.filter((n) => n.type === "period").map((n) => n.label),
          actors: timeline.actors,
          factsText: r.facts.map((f) => `${f.when} | ${f.what}`),
          partyNames: r.parties.map((p) => `${p.name}(${p.role}, ${p.side})`),
        },
        null,
        1,
      ),
    );
    expect(r.facts.length).toBeGreaterThanOrEqual(4);
    expect(timeline.nodes.filter((n) => n.type === "period").length).toBeGreaterThanOrEqual(2);
  }, 120_000);

  test("피고: 받은 소장을 읽고 쟁점·입장·예상 반론을 정리한다", async () => {
    const { readMatterDocs, organizeIssues } = await import("@/lib/ai/matter");
    const { composeIssueText, emptyMatter, mergeReading } = await import("@/lib/matters/model");
    const { maskForModel, maskNamesOf } = await import("@/lib/matters/policy");
    const { longDeepOf } = await import("@/lib/ai/models");
    const started = Date.now();
    const read = await readMatterDocs({
      images: [],
      texts: [{ name: "문서.txt", text: RECEIVED_COMPLAINT }],
    });
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const data = mergeReading({ ...emptyMatter(), mySide: "respondent" }, read.reading, 0);
    const masked = maskForModel(composeIssueText(data, 3_000), maskNamesOf(data, []));
    const out = await organizeIssues(masked.text, { tier: "light", long: true });
    const text = [
      ...out.issues.flatMap((i) => [i.title, ...i.points.map((p) => p.text)]),
      ...(out.plan?.sides ?? []).flatMap((s) => [s.stance ?? "", ...s.actions]),
      ...(out.plan?.rebuttals ?? []).flatMap((r) => [r.point, r.reply]),
    ].join("\n");
    console.log(
      JSON.stringify(
        {
          step: "defendant-read+issues",
          seconds: Math.round((Date.now() - started) / 1000),
          readCostUsd: Number(read.costUsd.toFixed(4)),
          issuesCostUsd: Number(out.costUsd.toFixed(4)),
          issuesCapUsd: longDeepOf("light").capUsd,
          ...summary(read.reading),
          issues: out.issues.map((i) => `${i.title} (근거 ${i.points.length})`),
          unknowns: out.unknowns,
          plan: out.plan,
          namesLeaked: ["박하늘", "정다온"].filter(
            (n) => masked.text.includes(n) || text.includes(n),
          ),
        },
        null,
        1,
      ),
    );
    expect(read.reading.doc.type).toBe("소장");
    expect(out.issues.length).toBeGreaterThan(0);
    // 이름은 가린 뒤에만 쟁점 정리로 간다
    expect(masked.text).not.toContain("박하늘");
    expect(masked.text).not.toContain("정다온");
    // 결과 확정·유불리 표현이 섞이지 않는다
    expect(/승소|패소|승산|확률|반드시|무조건/.test(text)).toBe(false);
  }, 240_000);
});
