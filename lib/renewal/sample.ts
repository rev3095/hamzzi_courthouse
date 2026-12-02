// 리뉴얼 화면의 '예시로 둘러보기' — 직접 쓴 가상 사건 한 건 (모델을 부르지 않는다, 로그인·횟수·예산 없음).
// 사람·회사·날짜·금액은 모두 지어낸 것이다. 승패·유불리 같은 판정은 담지 않는다 (절대 규칙 2).
// 근거 조문·판례는 싣지 않는다 — 확인되지 않은 인용을 예시에 두지 않는다 (절대 규칙 1).
import type { DeepPlan } from "@/lib/ai/deep-policy";
import { emptyMatter, type MatterData } from "@/lib/matters/model";
import type { Setup } from "./flow";

export const SAMPLE_NOTICE = "직접 쓴 가상 사건 예시 · 실제 사건이 아니에요";

export const SAMPLE_SETUP: Setup & { side: "plaintiff" } = { tracks: ["civil"], side: "plaintiff" };

export const SAMPLE_NARRATIVE =
  "2026년 3월 2일 김가람(임대인)과 원룸 임대차계약을 맺고 보증금을 보냈습니다. " +
  "2026년 3월 5일 입주했고, 2026년 9월 14일 계약을 끝내겠다고 문자로 알렸습니다. " +
  "2026년 10월 31일 이사하면서 열쇠를 돌려줬는데 김가람은 새 세입자가 구해지면 보증금을 주겠다고만 했습니다. " +
  "2026년 11월 10일 다시 전화했지만 받지 않았고, 2026년 11월 12일 한빛공인중개사사무소에서 새 세입자가 아직 없다는 말을 들었습니다.";

export const SAMPLE_MATTER: MatterData = {
  ...emptyMatter(),
  summary: "이사한 뒤에도 임대차보증금을 돌려받지 못한 일",
  mySide: "claimant",
  docs: [
    {
      id: "sd1",
      title: "적어 주신 사연",
      type: "기타",
      date: "",
      gist: "계약부터 이사 뒤 연락까지 있었던 일",
      pages: 0,
      addedAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "sd2",
      title: "계약 종료를 알린 문자 캡처",
      type: "메신저·문자 대화",
      date: "2026-09-14",
      gist: "계약을 끝내겠다고 알린 문자",
      pages: 1,
      addedAt: "2026-12-01T00:00:00.000Z",
    },
    {
      id: "sd3",
      title: "보증금 이체 확인증",
      type: "이체·거래 내역",
      date: "2026-03-02",
      gist: "보증금을 보낸 기록",
      pages: 1,
      addedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  parties: [
    { id: "sp1", name: "이서우", kind: "person", side: "claimant", role: "임차인", note: "" },
    { id: "sp2", name: "김가람", kind: "person", side: "respondent", role: "임대인", note: "" },
    {
      id: "sp3",
      name: "한빛공인중개사사무소",
      kind: "business",
      side: "other",
      role: "중개",
      note: "",
    },
  ],
  relations: [
    { id: "sr1", from: "sp1", to: "sp2", label: "임대차계약" },
    { id: "sr2", from: "sp3", to: "sp2", label: "새 세입자 중개" },
  ],
  facts: [
    {
      id: "sf1",
      when: "2026-03-02",
      what: "이서우가 김가람과 원룸 임대차계약을 맺음",
      docId: "sd1",
    },
    { id: "sf2", when: "2026-03-02", what: "이서우가 보증금을 계좌로 보냄", docId: "sd3" },
    { id: "sf3", when: "2026-03-05", what: "이서우가 입주함", docId: "sd1" },
    { id: "sf4", when: "2026-09-14", what: "이서우가 계약을 끝내겠다고 문자로 알림", docId: "sd2" },
    { id: "sf5", when: "2026-10-31", what: "이서우가 이사하면서 열쇠를 돌려줌", docId: "sd1" },
    {
      id: "sf6",
      when: "2026-10-31",
      what: "김가람이 새 세입자가 구해지면 보증금을 주겠다고 말함",
      docId: "sd1",
    },
    { id: "sf7", when: "2026-11-10", what: "김가람이 전화를 받지 않음", docId: "sd1" },
    {
      id: "sf8",
      when: "2026-11-12",
      what: "한빛공인중개사사무소가 새 세입자가 아직 없다고 알려 줌",
      docId: "sd1",
    },
  ],
  demands: [{ id: "sm1", what: "보증금을 돌려 달라", due: "", docId: "sd1" }],
  issues: [
    {
      id: "si1",
      title: "계약이 끝난 날을 언제로 볼 수 있는지",
      detail: "",
      points: [],
      unknowns: ["계약서에 적힌 계약 기간", "문자를 상대방이 읽은 날"],
      byAi: false,
    },
    {
      id: "si2",
      title: "새 세입자가 없다는 사정이 보증금 반환에 어떤 뜻을 갖는지",
      detail: "",
      points: [],
      unknowns: [],
      byAi: false,
    },
  ],
};

export const SAMPLE_PLAN: DeepPlan = {
  kinds: ["civil"],
  sides: [
    {
      party: "임차인",
      side: "claimant",
      actions: ["내용증명으로 반환을 요구하기", "임차권등기명령 신청을 살펴보기"],
      stance: "계약이 끝났고 집을 비웠으니 보증금을 돌려받아야 한다는 입장",
    },
    {
      party: "임대인",
      side: "respondent",
      actions: ["새 세입자를 구한 뒤 주겠다고 답하기"],
      stance: "새 세입자가 구해져야 돌려줄 수 있다는 입장",
    },
  ],
  prep: [
    { item: "임대차계약서", why: "계약 기간과 보증금을 확인해요" },
    { item: "계약 종료를 알린 문자", why: "언제 알렸는지 보여 줘요" },
    { item: "보증금 이체 확인증", why: "보낸 금액과 날짜를 보여 줘요" },
  ],
  rebuttals: [
    {
      issue: 1,
      by: "임대인",
      point: "계약을 끝낸다는 말을 제때 듣지 못했다고 말할 수 있어요",
      reply: "문자를 보낸 날과 상대방의 답을 함께 정리해 두세요",
    },
    {
      issue: 2,
      by: "임대인",
      point: "새 세입자가 구해질 때까지 기다려 달라고 말할 수 있어요",
      reply: "집을 비우고 열쇠를 돌려준 날을 자료로 보여 주세요",
    },
  ],
  docs: [{ kind: "demand-letter", why: "요구와 기한을 문서로 먼저 남겨요" }],
};
