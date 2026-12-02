// 리뉴얼 화면의 비로그인 체험 (2026-12-03 사용자 결정: 정식 서비스 전까지 로그인 없이도 쓸 수 있게 — 비로그인은 체험만).
// 사건 진행의 AI 경로 가운데 읽기(/matters/read)와 쟁점 정리(/matters/issues) 둘만, 본문에 trial: true를 보낸 비로그인 요청을 받는다 (server-only).
// 그 표시가 없는 비로그인 요청은 전처럼 UNAUTHENTICATED다 (기존 사건 화면에서 로그인이 풀린 요청이 조용히 체험으로 바뀌지 않게).
// 비로그인은 계정이 없어 아무것도 저장하지 않는다 — 결과는 응답으로만 가고 화면 메모리에만 있다.
// 이름 저장·표시 예외(DEC-053)는 로그인 계정 전용이라, 체험 결과의 개인 이름은 라우트가 "인물 A" 꼴로 바꿔 내보낸다 (절대 규칙 4).
// 거치는 장치 (절대 규칙 7·9): 하루 질문 횟수를 다 썼는지 + 같은 네트워크 상한(matterCaller) → 본문 검증·남용 검사(라우트)
// → 같은 네트워크 하루 체험 횟수(hitTrialRate) → 무료 모드·전체 예산·정산(runMatterAi) → 쟁점 정리가 끝나면 하루 질문 1회 차감(consumeTrialQuestion).
// 읽기는 서류 분석(/casefiles/read)처럼 횟수를 차감하지 않는다 — 차감은 뒤따르는 쟁점 정리에서 한다.
import "server-only";
import { ApiError } from "@/lib/api/errors";
import type { RequestScope } from "@/lib/api/route";
import { MATTER_TRIAL_RATE, assertRateLimit } from "@/lib/auth/rate-limit";
import { assertQuestionAllowed, rejectOffTopic } from "@/lib/inquiries/abuse-guard";
import {
  assertAnonQuota,
  assertConsumed,
  countsAnonQuota,
  type Owner,
} from "@/lib/inquiries/policy";
import {
  assertAnonIpAvailable,
  consumeAnonQuestion,
  getAnonQuestionsUsed,
  resolveOwner,
} from "@/lib/inquiries/store";
import { scanInput } from "@/lib/pii";
import { requireMatterUser, type MatterUser } from "./store";

type AnonOwner = Extract<Owner, { kind: "anon" }>;
export type MatterCaller =
  { trial: false; user: MatterUser } | { trial: true; user: MatterUser; owner: AnonOwner };

/**
 * 로그인 사용자는 그대로, 비로그인은 wantsTrial(본문 trial: true)일 때만 체험으로 받는다.
 * 체험이면 하루 질문 횟수를 다 썼는지와 같은 네트워크 상한을 여기서 본다 (차감은 하지 않는다).
 */
export async function matterCaller(
  scope: RequestScope,
  headers: Headers,
  wantsTrial: boolean,
): Promise<MatterCaller> {
  try {
    return { trial: false, user: await requireMatterUser(scope) };
  } catch (e) {
    if (!(e instanceof ApiError) || e.code !== "UNAUTHENTICATED" || !wantsTrial) throw e;
  }
  const owner = await resolveOwner(scope, { create: true });
  if (!owner || owner.kind !== "anon") throw new ApiError("UNAUTHENTICATED");
  if (countsAnonQuota(owner)) {
    assertAnonQuota(await getAnonQuestionsUsed(owner.anonSessionId));
    await assertAnonIpAvailable(headers);
  }
  // 계정 번호가 없다 — runMatterAi에는 rateChecked로 넘겨 계정별 횟수를 다시 세지 않게 한다
  return { trial: true, user: { userId: "", admin: owner.admin === true }, owner };
}

/** 체험에서 직접 적은 글의 남용 검사 — 가린 문장으로 판별한다 (절대 규칙 9 ①②) */
export async function assertTrialTextAllowed(
  text: string,
  owner: AnonOwner,
  headers: Headers,
  opts: { repetition?: boolean } = {},
) {
  await assertQuestionAllowed(scanInput(text).maskedText, owner, headers, opts);
}

/** 같은 네트워크 하루 체험 횟수 — 본문 검증·남용 검사를 지난 요청만 센다 (모델 호출 직전에 부른다) */
export async function hitTrialRate(owner: AnonOwner, headers: Headers) {
  if (!owner.admin) await assertRateLimit(MATTER_TRIAL_RATE, headers);
}

/**
 * 체험 쟁점 정리가 끝난 뒤 하루 질문 횟수 1회를 쓴다 (절대 규칙 7). 동시에 보낸 요청이 앞의 검사를 함께 지나
 * 차감에서 한도를 넘으면 결과를 내보내지 않고 한도 오류로 바꾼다 — analyze가 결과 저장과 차감을 한 번에 하는 것과 같은 기준
 */
export async function consumeTrialQuestion(owner: AnonOwner, headers: Headers) {
  if (countsAnonQuota(owner)) assertConsumed(await consumeAnonQuestion(owner.anonSessionId, headers));
}

/** 체험에서 모델이 법률 무관으로 본 글 — 경고를 하나 세고 거절한다 (절대 규칙 9 ③) */
export const rejectTrialOffTopic = (owner: AnonOwner, headers: Headers) =>
  rejectOffTopic(owner, headers);
