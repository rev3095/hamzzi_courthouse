// 앱의 전문 에이전트 연결 (F-018, DEC-057). 웹 components/assistants/AssistantChat과 같은 길을 간다:
//   POST /inquiries (scanInput 마스킹·민감정보 동의 — 절대 규칙 4) → 둘째 질문부터 parentInquiryId로 이어 묻기
//   → POST /inquiries/{id}/analyze { assistant } (하루 횟수·비용 상한·인용 검증은 서버가 그대로 — 절대 규칙 1·7)
// 답변 단계는 서버가 Pro Max로 고정한다(ASSISTANT_ANSWER_TIER). 대화 한마디(Haiku)는 같은 analyze 응답의 result.assistantTalk로 온다 —
// 따로 부르는 경로가 없다. 분석은 한 번만 부른다(재시도 없음 — 이중 과금 방지).
// 아카이브는 앱 안에 묶은 저장소 JSON을 읽는다(서버 호출 없음, 오프라인에서도 보인다). 에이전트마다 따로 나눠 필요할 때 읽는다.
import { AI_NOTICE } from "@/lib/api/respond";
import { ASSISTANT_ANSWER_TIER, type AssistantId } from "@/lib/assistants/agents";
import { rescreenItem, type ArchiveItem } from "@/lib/assistants/archive";
import { ARCHIVE_SCENARIOS } from "@/lib/assistants/archive-scenarios";
import { post, type Analyzed, type ApiResult } from "./api";

type Created = {
  id: string;
  maskedText: string;
  piiFindings: { type: string }[];
  piiConfirmationRequired: boolean;
};

/** 질문 만들기. parentInquiryId가 있으면 이어 묻기(서버가 소유·분석 완료를 확인한다) */
export const createAssistantInquiry = (
  text: string,
  opts: { sensitiveConsent?: boolean; parentInquiryId?: string | null } = {},
): Promise<ApiResult<Created>> =>
  post<Created>("/inquiries", {
    text,
    ...(opts.sensitiveConsent && { sensitiveConsent: true }),
    ...(opts.parentInquiryId && { parentInquiryId: opts.parentInquiryId }),
  });

/** 에이전트 분석. 서버가 받는 정해진 값만 보낸다. 답변까지 오래 걸려 대기 120초 */
export const analyzeWithAssistant = (id: string, assistant: AssistantId) =>
  post<Analyzed>(`/inquiries/${id}/analyze`, { tier: ASSISTANT_ANSWER_TIER, assistant }, 120_000);

const LOADERS: Record<AssistantId, () => Promise<{ items: ArchiveItem[] }>> = {
  home: () =>
    import("@/lib/assistants/archive-data/home.json").then(
      (m) => m.default as unknown as { items: ArchiveItem[] },
    ),
  report: () =>
    import("@/lib/assistants/archive-data/report.json").then(
      (m) => m.default as unknown as { items: ArchiveItem[] },
    ),
  market: () =>
    import("@/lib/assistants/archive-data/market.json").then(
      (m) => m.default as unknown as { items: ArchiveItem[] },
    ),
};

const order = new Map(ARCHIVE_SCENARIOS.map((s, i) => [s.id, i]));

/**
 * 에이전트의 아카이브 (시나리오 순서). 웹 lib/assistants/archive-data.ts와 같은 처리:
 * AI 고지는 지금 상수(AI_NOTICE)로 바꾸고(절대 규칙 6), 정리 문장은 지금 규칙(rescreenItem)으로 다시 거른다.
 */
export async function loadArchive(id: AssistantId): Promise<ArchiveItem[]> {
  const data = await LOADERS[id]();
  return data.items
    .map((i) => rescreenItem({ ...i, result: { ...i.result, aiNotice: AI_NOTICE } }))
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
}
