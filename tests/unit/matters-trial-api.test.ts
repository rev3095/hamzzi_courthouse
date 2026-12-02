// @vitest-environment node
// 리뉴얼 화면의 비로그인 체험 (2026-12-03 사용자 결정) — /matters/read · /matters/issues만 비로그인을 받는다.
// 횟수 장치·남용 검사를 먼저 거치고, 저장하지 않으며, 개인 이름은 바꿔서 내보내고, Light(Haiku)로 고정한다.
// 저장소·모델은 모두 가짜다 (절대 규칙 8). 이름은 가상이다.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";
import { MATTER_READ_WEIGHT, longDeepOf } from "@/lib/ai/models";
import { maskReadingNames } from "@/lib/matters/policy";
import { EVIDENCE_LIST_HEAD } from "@/lib/renewal/flow";

vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({
  requireMatterUser: vi.fn(),
  getMatter: vi.fn(),
  createMatter: vi.fn(),
  saveMatter: vi.fn(),
}));
vi.mock("@/lib/matters/store", () => store);
const inq = vi.hoisted(() => ({
  resolveOwner: vi.fn(),
  getAnonQuestionsUsed: vi.fn(),
  assertAnonIpAvailable: vi.fn(),
  consumeAnonQuestion: vi.fn(),
}));
vi.mock("@/lib/inquiries/store", () => inq);
const guard = vi.hoisted(() => ({ assertQuestionAllowed: vi.fn(), rejectOffTopic: vi.fn() }));
vi.mock("@/lib/inquiries/abuse-guard", () => guard);
const rate = vi.hoisted(() => ({
  assertRateLimit: vi.fn(),
  assertUserRate: vi.fn(),
  tryAiQuota: vi.fn(),
  settleAiQuota: vi.fn(),
}));
vi.mock("@/lib/auth/rate-limit", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth/rate-limit")>()),
  ...rate,
}));
const mode = vi.hoisted(() => ({ aiMode: vi.fn() }));
vi.mock("@/lib/ai/mode", () => mode);
const ai = vi.hoisted(() => ({ readMatterDocs: vi.fn(), organizeIssues: vi.fn() }));
vi.mock("@/lib/ai/matter", () => ai);

const { POST: read } = await import("@/app/api/v1/matters/read/route");
const { POST: issues } = await import("@/app/api/v1/matters/issues/route");
const { MATTER_TRIAL_RATE } = await import("@/lib/auth/rate-limit");
const { ANON_QUESTION_LIMIT } = await import("@/lib/inquiries/policy");

const req = (path: string, body: unknown) =>
  new Request(`http://localhost/api/v1/${path}`, { method: "POST", body: JSON.stringify(body) });
const OWNER = { kind: "anon", anonSessionId: "a-1" };
const READING = {
  doc: { type: "소장", title: "김가상의 소장", date: "", gist: "김가상이 낸 소장" },
  parties: [
    { name: "김가상", kind: "person", side: "claimant", role: "원고", note: "" },
    { name: "이나래", kind: "person", side: "respondent", role: "피고", note: "김가상의 지인" },
    { name: "가상상사 주식회사", kind: "company", side: "other", role: "거래처", note: "" },
  ],
  relations: [{ from: "김가상", to: "이나래", label: "돈을 빌려줌" }],
  facts: [{ when: "2026년 3월", what: "김가상이 이나래에게 돈을 보냄" }],
  demands: [{ what: "이나래는 김가상에게 갚을 것", due: "" }],
  clauses: [],
};
const READ_BODY = {
  texts: [
    {
      name: "사연.txt",
      text: `빌려준 돈을 돌려받지 못했습니다.\n\n${EVIDENCE_LIST_HEAD}\n1. 사진\n2. 사진\n3. 사진`,
    },
    { name: "받은문서.docx", text: "소 장\n원고 김가상" },
  ],
  consent: { images: true, sensitive: true },
  trial: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  store.requireMatterUser.mockRejectedValue(new ApiError("UNAUTHENTICATED"));
  inq.consumeAnonQuestion.mockResolvedValue("ok");
  inq.resolveOwner.mockResolvedValue(OWNER);
  inq.getAnonQuestionsUsed.mockResolvedValue(0);
  mode.aiMode.mockReturnValue("paid");
  rate.tryAiQuota.mockResolvedValue(true);
  ai.readMatterDocs.mockResolvedValue({
    ok: true,
    reading: READING,
    citations: null,
    costUsd: 0.004,
  });
  ai.organizeIssues.mockResolvedValue({ issues: [], unknowns: [], plan: null, costUsd: 0.003 });
});

describe("F-016 리뉴얼 비로그인 체험: 개인 이름 바꾸기 (절대 규칙 4)", () => {
  test("개인 이름만 '인물 A' 꼴로 바꾸고 회사 이름은 그대로 둔다", () => {
    const out = maskReadingNames(READING as Parameters<typeof maskReadingNames>[0]);
    const text = JSON.stringify(out);
    expect(text).not.toContain("김가상");
    expect(text).not.toContain("이나래");
    expect(text).toContain("가상상사 주식회사");
    expect(out.parties.map((p) => p.name)).toEqual(["인물 A", "인물 B", "가상상사 주식회사"]);
    expect(out.relations[0]).toEqual({ from: "인물 A", to: "인물 B", label: "돈을 빌려줌" });
    expect(out.facts[0].what).toBe("인물 A이 인물 B에게 돈을 보냄");
  });

  test("띄어 쓴 이름과 서류 종류·날짜 칸도 바꾸고, 당사자가 없어도 연락처 꼴은 가린다", () => {
    const spaced = maskReadingNames({
      ...READING,
      doc: { type: "김가상 진술서", title: "", date: "김 가상 작성", gist: "" },
      facts: [{ when: "", what: "김 가상이 연락함" }],
    } as Parameters<typeof maskReadingNames>[0]);
    expect(JSON.stringify(spaced)).not.toMatch(/김\s*가상/);
    const none = maskReadingNames({
      ...READING,
      parties: [],
      relations: [],
      demands: [],
      doc: { type: "문자", title: "", date: "", gist: "" },
      facts: [{ when: "", what: "010-1234-5678로 연락함" }],
    } as Parameters<typeof maskReadingNames>[0]);
    expect(JSON.stringify(none)).not.toContain("010-1234-5678");
  });
});

describe("F-016 리뉴얼 비로그인 체험: POST /matters/read", () => {
  test("횟수 장치·남용 검사 뒤에 읽고, 이름을 바꿔 돌려주며 저장하지 않는다", async () => {
    const res = await read(req("matters/read", READ_BODY), undefined);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(inq.assertAnonIpAvailable).toHaveBeenCalled();
    expect(rate.assertRateLimit).toHaveBeenCalledWith(MATTER_TRIAL_RATE, expect.anything());
    // 모든 글에 남용 검사를 건다 — 글 전체는 문서 기준으로, 직접 적은 사연은 증거 목록 앞을 질문 기준으로
    // (파일 이름은 브라우저가 보내는 값이라 확장자로 검사를 건너뛰지 않는다). 검사에는 가린 글만 간다
    const checks = guard.assertQuestionAllowed.mock.calls.map((c) => [c[0], c[3]]);
    expect(checks).toHaveLength(3);
    expect(checks[0]).toEqual([READ_BODY.texts[0].text, { document: true }]);
    expect(checks[1]).toEqual(["빌려준 돈을 돌려받지 못했습니다.", {}]);
    expect(checks[2][1]).toEqual({ document: true });
    expect(String(checks[2][0])).toContain("소 장");
    expect(String(checks[2][0])).not.toContain("김가상");
    // 읽기는 하루 질문 횟수를 차감하지 않는다 (차감은 쟁점 정리에서)
    expect(inq.consumeAnonQuestion).not.toHaveBeenCalled();
    // 계정별 횟수는 세지 않는다 (계정이 없다)
    expect(rate.assertUserRate).not.toHaveBeenCalled();
    expect(rate.tryAiQuota).toHaveBeenCalledWith(MATTER_READ_WEIGHT);
    expect(rate.settleAiQuota).toHaveBeenCalledWith(MATTER_READ_WEIGHT, 0.004);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("김가상");
    expect(text).toContain("인물 A");
    expect(store.createMatter).not.toHaveBeenCalled();
    expect(store.saveMatter).not.toHaveBeenCalled();
  });

  test("하루 질문 횟수를 다 썼거나 체험 횟수를 넘거나 남용 검사에 걸리면 모델을 부르지 않는다", async () => {
    inq.getAnonQuestionsUsed.mockResolvedValueOnce(ANON_QUESTION_LIMIT);
    expect((await read(req("matters/read", READ_BODY), undefined)).status).toBe(401);
    rate.assertRateLimit.mockRejectedValueOnce(new ApiError("RATE_LIMITED"));
    expect((await read(req("matters/read", READ_BODY), undefined)).status).toBe(429);
    guard.assertQuestionAllowed.mockRejectedValueOnce(new ApiError("OFF_TOPIC"));
    expect((await read(req("matters/read", READ_BODY), undefined)).status).toBe(422);
    expect(ai.readMatterDocs).not.toHaveBeenCalled();
    expect(rate.tryAiQuota).not.toHaveBeenCalled();
  });

  test("체험 표시(trial: true)가 없는 비로그인 요청은 전처럼 401이고, 남용 검사에 걸린 요청은 체험 횟수를 쓰지 않는다", async () => {
    const res = await read(req("matters/read", { ...READ_BODY, trial: undefined }), undefined);
    expect(res.status).toBe(401);
    expect(inq.resolveOwner).not.toHaveBeenCalled();
    guard.assertQuestionAllowed.mockRejectedValueOnce(new ApiError("OFF_TOPIC"));
    await read(req("matters/read", READ_BODY), undefined);
    expect(rate.assertRateLimit).not.toHaveBeenCalled();
  });

  test("세션을 만들 수 없으면 401", async () => {
    inq.resolveOwner.mockResolvedValue(null);
    expect((await read(req("matters/read", READ_BODY), undefined)).status).toBe(401);
    expect(ai.readMatterDocs).not.toHaveBeenCalled();
  });
});

describe("F-016 리뉴얼 비로그인 체험: POST /matters/issues", () => {
  const BODY = {
    text: "인물 A이 인물 B에게 돈을 빌려주었고 연락처는 010-1234-5678이다.",
    personNames: [],
    tier: "max",
    plan: true,
    consent: true,
    trial: true,
  };

  test("사건 번호 없이 받고, 가린 글로 남용 검사 뒤 Light(Haiku)로만 부른다", async () => {
    const res = await issues(req("matters/issues", BODY), undefined);
    expect(res.status).toBe(200);
    expect(store.getMatter).not.toHaveBeenCalled();
    expect(rate.assertRateLimit).toHaveBeenCalledWith(MATTER_TRIAL_RATE, expect.anything());
    const [sent, opts] = ai.organizeIssues.mock.calls[0];
    expect(sent).not.toContain("010-1234-5678");
    expect(guard.assertQuestionAllowed.mock.calls[0][0]).toBe(sent);
    expect(opts).toEqual({ tier: "light", long: true, onCost: expect.any(Function) });
    expect(rate.tryAiQuota).toHaveBeenCalledWith(longDeepOf("light").weight);
    // 쟁점 정리를 마치면 비로그인 하루 질문 1회를 쓴다 (절대 규칙 7)
    expect(inq.consumeAnonQuestion).toHaveBeenCalledTimes(1);
    expect(inq.consumeAnonQuestion.mock.calls[0][0]).toBe("a-1");
    // 동시에 보낸 요청이 차감에서 한도를 넘으면 결과를 내보내지 않는다
    inq.consumeAnonQuestion.mockResolvedValueOnce("session_limit");
    const over = await issues(req("matters/issues", BODY), undefined);
    expect(over.status).toBe(401);
    expect(JSON.stringify(await over.json())).not.toContain("issues");
  });

  test("사건 번호가 붙었거나 체험 표시가 없으면 401, 모델을 못 부르면 횟수를 쓰지 않고, 모델이 법률 무관으로 보면 경고를 센다", async () => {
    const withId = { ...BODY, matterId: "11111111-2222-4333-8444-555555555555" };
    expect((await issues(req("matters/issues", withId), undefined)).status).toBe(401);
    const plain = await issues(req("matters/issues", { ...BODY, trial: undefined }), undefined);
    expect(plain.status).toBe(401);
    expect(ai.organizeIssues).not.toHaveBeenCalled();

    rate.tryAiQuota.mockResolvedValueOnce(false);
    await issues(req("matters/issues", BODY), undefined);
    expect(inq.consumeAnonQuestion).not.toHaveBeenCalled();

    ai.organizeIssues.mockRejectedValueOnce(new ApiError("OFF_TOPIC", { reason: "model" }));
    guard.rejectOffTopic.mockRejectedValueOnce(new ApiError("OFF_TOPIC", { reason: "model" }));
    expect((await issues(req("matters/issues", BODY), undefined)).status).toBe(422);
    expect(guard.rejectOffTopic).toHaveBeenCalledTimes(1);
    expect(inq.consumeAnonQuestion).not.toHaveBeenCalled();
  });

  test("plan이 없어도 체험은 Light로 고정하고, 동의가 없으면 409", async () => {
    await issues(req("matters/issues", { ...BODY, plan: undefined }), undefined);
    expect(ai.organizeIssues.mock.calls[0][1]).toEqual({
      tier: "light",
      long: false,
      onCost: expect.any(Function),
    });
    const no = await issues(req("matters/issues", { ...BODY, consent: false }), undefined);
    expect(no.status).toBe(409);
    expect(ai.organizeIssues).toHaveBeenCalledTimes(1);
  });
});
