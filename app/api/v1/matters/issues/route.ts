// POST /api/v1/matters/issues — 사건 진행: 쟁점 정리 (F-016 AC3, DEC-053, API.md). 로그인 사용자 + 비로그인 체험(리뉴얼 화면, 2026-12-03).
// 비로그인 체험: 저장된 사건이 없어 matterId 없이 받고, 횟수 장치·남용 검사(절대 규칙 9)를 먼저 거치며 Light(Haiku)로 고정한다.
// 본문 { text, matterId, personNames?, tier?, consent: true }. 사건 글은 여기서 이름·연락처를 가린 뒤에만 모델·법제처 검색으로 간다 (절대 규칙 4).
// 가릴 이름은 서버가 저장된 그 사건의 당사자에서 직접 모은다(maskNamesOf). 브라우저가 보낸 personNames는 더할 뿐이다.
// 기존 DeepSearch 경로(구조화 → 쟁점별 검색 → 답변)와 인용 검증을 그대로 쓰고, 검증을 통과한 문단만 쟁점에 잇는다 (절대 규칙 1).
// 쟁점은 "살펴볼 질문"이다 — 승패·유불리·책임을 판정하지 않는다 (절대 규칙 2). 결과는 여기서 저장하지 않는다.
import { organizeIssues } from "@/lib/ai/matter";
import { isTierId, longDeepOf, tierOf } from "@/lib/ai/models";
import { ApiError } from "@/lib/api/errors";
import { AI_NOTICE, ok } from "@/lib/api/respond";
import { readJson, withRoute } from "@/lib/api/route";
import { MAX_INPUT_CHARS } from "@/lib/inquiries/policy";
import { runMatterAi } from "@/lib/matters/ai-gate";
import {
  maskForModel,
  maskNamesOf,
  parseTextRequest,
  parseTrialTextRequest,
} from "@/lib/matters/policy";
import { getMatter } from "@/lib/matters/store";
import {
  assertTrialTextAllowed,
  consumeTrialQuestion,
  hitTrialRate,
  matterCaller,
  rejectTrialOffTopic,
} from "@/lib/matters/trial";

/** 구조화 + 쟁점별 검색 + 답변 + 인용 검증 */
export const maxDuration = 120;

export const POST = withRoute(async (req, _ctx, scope) => {
  const body = (await readJson<Record<string, unknown>>(req)) ?? {};
  // 비로그인은 본문에 trial: true(리뉴얼 화면)가 있고 사건 번호가 없을 때만 체험으로 받는다 — 아니면 전처럼 401
  const caller = await matterCaller(
    scope,
    req.headers,
    body.trial === true && body.matterId === undefined,
  );
  const parsed = caller.trial
    ? { ...parseTrialTextRequest(body, MAX_INPUT_CHARS), matterId: null }
    : parseTextRequest(body, MAX_INPUT_CHARS);
  const tier = body.tier ?? null;
  if (tier !== null && !isTierId(tier)) {
    throw new ApiError("VALIDATION_ERROR", { fields: ["tier"] });
  }
  // 가린 사건 글을 AI 모델과 법제처 검색으로 보내는 데 대한 동의 (민감정보가 섞일 수 있다)
  if (body.consent !== true) throw new ApiError("CONSENT_REQUIRED", { kind: "sensitive_info" });

  const masked = maskForModel(
    parsed.text,
    parsed.matterId
      ? maskNamesOf((await getMatter(caller.user.userId, parsed.matterId)).data, parsed.personNames)
      : parsed.personNames,
  );
  // 체험: 유료 모델 전에 남용 검사 (절대 규칙 9 ①②) → 같은 네트워크 하루 체험 횟수
  if (caller.trial) {
    await assertTrialTextAllowed(masked.text, caller.owner, req.headers);
    await hitTrialRate(caller.owner, req.headers);
  }
  // plan: true(리뉴얼 화면)면 긴 질문 설정으로 돌려 사건 정리판(입장·예상 반론과 대응)을 함께 받는다 — 예산도 그 상한으로 잡는다.
  // 이 길은 보낸 tier와 상관없이 Light(Haiku)로 고정한다 (리뉴얼 화면의 AI는 모두 Haiku)
  const long = body.plan === true;
  const profile = tierOf(long || caller.trial ? "light" : tier);
  const r = await runMatterAi(
    caller.user,
    long ? longDeepOf(profile.id).weight : profile.deep.weight,
    // 모델 호출이 끝난 시점의 금액을 알려 둔다 — 법률 무관 거절·검증 실패로 끝나도 실제 쓴 금액만 정산되게
    (noteCost) => organizeIssues(masked.text, { tier: profile.id, long, onCost: noteCost }),
    { rateChecked: caller.trial },
  ).catch(async (e: unknown) => {
    // 체험: 모델이 법률 무관으로 본 글은 경고를 하나 세고 거절한다 (절대 규칙 9 ③ — 계정이 없어 네트워크로 센다)
    if (caller.trial && e instanceof ApiError && e.code === "OFF_TOPIC") {
      return rejectTrialOffTopic(caller.owner, req.headers);
    }
    throw e;
  });
  // 체험: 쟁점 정리를 마치면 비로그인 하루 질문 1회를 쓴다 (절대 규칙 7)
  if (caller.trial && !r.skipped) await consumeTrialQuestion(caller.owner, req.headers);
  const res = ok(
    r.skipped
      ? { issues: [], unknowns: [], plan: null, ai: r.skipped, notice: null }
      : {
          issues: r.out.issues,
          unknowns: r.out.unknowns,
          plan: r.out.plan,
          ai: { used: true },
          notice: AI_NOTICE,
        },
    scope.requestId,
  );
  res.headers.set("cache-control", "no-store");
  return res;
});
