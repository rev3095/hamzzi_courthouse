import "server-only";

import {
  HELPER_WEIGHT,
  periodBudget,
  usdToMicro,
  weeklyBudgetUsd,
  weightToMicro,
  type PeriodBudget,
} from "@/lib/ai/models";
import { ApiError } from "@/lib/api/errors";
import { hashUserId } from "@/lib/api/log";
import { createServiceClient } from "@/lib/supabase/server";
import { requestIpHash } from "./ip";

// 레이트 리밋 (API.md 1절, DEC-017 제안). 요청 IP의 솔트 해시를 키로 DB 함수 hit_rate_limit가 고정 창으로 센다.
// 비로그인 하루 질문 횟수(DEC-010)와는 별개다. 솔트가 없는 개발 환경에서는 세지 않는다.

export type RateRule = { bucket: string; limit: number; windowSeconds: number };

/** 판례 목록 검색: 같은 네트워크 1시간 60회 */
export const SEARCH_RATE: RateRule = { bucket: "search", limit: 60, windowSeconds: 3600 };
/** 판례·조문 상세: 같은 네트워크 1시간 120회 */
export const LOOKUP_RATE: RateRule = { bucket: "lookup", limit: 120, windowSeconds: 3600 };
/** 피드백·기록 삭제: 같은 네트워크 1시간 30회 */
export const WRITE_RATE: RateRule = { bucket: "write", limit: 30, windowSeconds: 3600 };
/** 예시 질문 재생(DEC-027): 하루 횟수에 들어가지 않는 대신 같은 네트워크 1시간 30회 — 행이 끝없이 쌓이지 않게 */
export const EXAMPLE_RATE: RateRule = { bucket: "example", limit: 30, windowSeconds: 3600 };
/**
 * 질문 초안 만들기(POST /inquiries, DEC-078): 1시간 60회(비로그인은 같은 네트워크, 로그인은 계정 기준) — 분석 없이 초안 행·익명 세션만 끝없이 쌓는 것을 막는다.
 * 하루 질문 횟수(비로그인 10·로그인 30)보다 넉넉해 보통 쓰임에는 닿지 않는다. 예시 질문·이어 묻기도 함께 센다. 관리자 모드는 받지 않는다
 */
export const INQUIRY_CREATE_RATE: RateRule = {
  bucket: "inquiry_create",
  limit: 60,
  windowSeconds: 3600,
};
/** 문서 초안 도우미(DEC-023): 같은 네트워크 1시간 10회 (유료 호출이라 따로 센다) */
export const DOC_DRAFT_RATE: RateRule = { bucket: "doc_draft", limit: 10, windowSeconds: 3600 };
/** 법령 쉬운 설명(DEC-074): 같은 네트워크 1시간 20회 (유료 호출일 수 있어 법령 조회와 따로 센다) */
export const LAW_EASY_RATE: RateRule = { bucket: "law_easy", limit: 20, windowSeconds: 3600 };
/** 검색 '물어보기' AI 답(DEC-076)을 새로 만드는 횟수: 같은 네트워크 1시간 30회. 저장해 둔 답을 다시 보는 것은 세지 않는다 */
export const SEARCH_ANSWER_RATE: RateRule = {
  bucket: "search_answer",
  limit: 30,
  windowSeconds: 3600,
};
/** 같은 네트워크가 같은 법령의 쉬운 설명을 모델로 만들 수 있는 하루(24시간 창) 횟수 (사용자 결정 2026-11-27) */
export const LAW_EASY_DAILY_LIMIT = 20;
/** 법령마다 따로 세는 하루 통. 통 이름에는 공개 법령 이름만 들어간다 */
export const lawEasyDailyRule = (lawName: string): RateRule => ({
  bucket: `law_easy_day:${lawName.normalize("NFKC").replace(/\s+/g, "")}`,
  limit: LAW_EASY_DAILY_LIMIT,
  windowSeconds: 86_400,
});
/** 하루 통을 한 번 센다. 넘었으면 false (오류로 막지 않고 모델 없는 정리로 돌린다) */
export async function tryLawEasyDaily(lawName: string, headers: Headers): Promise<boolean> {
  try {
    await assertRateLimit(lawEasyDailyRule(lawName), headers);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.code === "RATE_LIMITED") return false;
    throw e;
  }
}
/** 서류 판독(F-015, DEC-052): 같은 네트워크 1시간 10회 (유료 호출이고 질문 횟수는 분석 때 세므로 따로 막는다) */
export const CASEFILE_RATE: RateRule = { bucket: "casefile", limit: 10, windowSeconds: 3600 };
/** 법인·사업자 공개 정보 조회(F-015): 같은 네트워크 1시간 30회 (외부 공식 API 호출) */
export const BUSINESS_RATE: RateRule = { bucket: "business", limit: 30, windowSeconds: 3600 };

/** 사건 진행(F-016, DEC-053)의 AI 기능: 로그인 사용자 한 사람이 하루(24시간 창) 30회 — 임시값 */
export const MATTER_AI_RATE: RateRule = { bucket: "matter_ai", limit: 30, windowSeconds: 86_400 };
/**
 * 기업 조사(F-016 AC4, DEC-078): 로그인 사용자 한 사람이 하루(24시간 창) 5회. 한 번에 잡아 두는 금액이 가장 큰 호출이라
 * 사건 진행 AI 하루 횟수(MATTER_AI_RATE)와 따로 더 좁게 센다. 관리자 모드는 받지 않는다
 */
export const COMPANY_DAILY_RATE: RateRule = {
  bucket: "matter_company",
  limit: 5,
  windowSeconds: 86_400,
};
/** 리뉴얼 화면 비로그인 체험(2026-12-03): 읽기·쟁점 정리를 합쳐 같은 네트워크 하루(24시간 창) 6회 — 임시값 */
export const MATTER_TRIAL_RATE: RateRule = {
  bucket: "matter_trial",
  limit: 6,
  windowSeconds: 86_400,
};
/** 사건 자동 정리(DEC-073, Haiku): 자료가 바뀔 때마다 불러도 된다는 사용자 결정이라 따로 넉넉히 — 로그인 사용자 하루 120회 (임시값) */
export const MATTER_AUTO_RATE: RateRule = {
  bucket: "matter_auto",
  limit: 120,
  windowSeconds: 86_400,
};

/**
 * 유료(Claude) 분석 전체 상한 (DEC-026·036·078). 주간 금액 하나만 둔다(기본 $80, DEC-031 임시 — 하루 상한 없음).
 * **실제로 쓴 금액만 차감한다** (DEC-078, 2026-12-03 사용자 결정 — 이전에는 주간 규칙에서 단계 상한 전액을 차감하고 돌려주지 않았다):
 * 호출 전에 그 호출의 상한(가중치 × $0.0015, lib/ai/models.ts)을 먼저 잡아 두고(`reserve_ai_budget`),
 * 답변 뒤 `settleAiQuota`가 실제 비용과의 차액을 돌려준다(`settle_ai_budget`). 먼저 잡아 두므로 합계가 상한을 넘는 호출은 나가지 않고,
 * 정산까지 간 요청은 실제로 쓴 금액만 남는다(모델을 쓰지 않았으면 0). 정산 전에 예외로 끝난 요청은 금액을 모르므로
 * 잡아 둔 금액이 그대로 남는다(덜 빠지는 쪽이 아니라 더 빠지는 쪽). 금액 단위는 100만분의 1달러(정수).
 * 주간 창은 date_bin 기준(2000-01-01 토요일 00:00 UTC) → 매주 토요일 09:00 KST에 새로 시작한다(`windowStartIso`).
 * 카운터 행은 파기 배치가 창 시작 8일 뒤에 지운다 (마이그레이션 20261117160154_ai_weekly_quota_retention.sql).
 * 기간 예산(DEC-040, 2026-11-25까지 $95)은 끝났다 — 그 기간에는 같은 방식으로 기간 통 하나를 썼다(`periodBudget`).
 */
type Env = Record<string, string | undefined>;

/** 주간 금액 카운터의 통 이름 (rate_limit_hits.bucket, 키는 'global') */
export const AI_WEEK_BUCKET = "ai_week_usd";
const WEEK_SECONDS = 604_800;

/** 지금 적용되는 예산 통: 기간 예산 중이면 그 기간, 아니면 이번 주(토 09:00 KST 시작) */
export function activeAiBudget(now: Date = new Date(), env: Env = process.env): PeriodBudget {
  return (
    periodBudget(now, env) ?? {
      bucket: AI_WEEK_BUCKET,
      startsAt: windowStartIso(WEEK_SECONDS, now),
      limitMicro: usdToMicro(weeklyBudgetUsd(env)),
    }
  );
}

/**
 * 유료 호출 1건을 쓸 수 있는지. 넘으면 false — 호출한 쪽이 무료 모드로 처리한다.
 * weight는 단계의 가중치(TIERS[tier].weight). 문서 초안·절차 분류는 기본값 1.
 * 그 호출의 상한 금액을 먼저 잡아 둔다 — 호출이 끝나면(실패해도) settleAiQuota로 정산한다.
 */
export async function tryAiQuota(
  weight: number = HELPER_WEIGHT,
  env: Env = process.env,
  now: Date = new Date(),
): Promise<boolean> {
  const budget = activeAiBudget(now, env);
  if (budget.limitMicro === 0) return false;
  const { data, error } = await createServiceClient().rpc("reserve_ai_budget", {
    p_bucket: budget.bucket,
    p_start: budget.startsAt,
    p_limit: budget.limitMicro,
    p_amount: weightToMicro(weight),
  });
  if (error) throw new Error("reserve_ai_budget 실패");
  return data === true;
}

/** DB 함수 reserve_ai_budget의 한도 인자 최댓값(int). 이미 쓴 초과분을 상한 검사 없이 더할 때 쓴다 */
const PG_INT_MAX = 2_147_483_647;

/**
 * 예산 정산: tryAiQuota가 잡아 둔 상한 금액 중 실제로 쓰지 않은 몫을 돌려준다.
 * actualUsd는 그 호출들이 실제로 쓴 Claude 비용(withCostCap의 spentUsd, 웹 검색 요금 포함).
 * 실제 비용이 잡아 둔 금액보다 크면(도구가 가져온 글처럼 호출 전에 셀 수 없는 입력) 넘은 몫을 더 차감한다.
 * 이미 쓴 돈이라 상한 검사 없이 더한다(reserve_ai_budget에 한도 최댓값) — 그 뒤 호출은 남은 예산이 줄어든 만큼 막힌다.
 * 정산이 실패해도 분석 결과를 막지 않는다.
 */
export async function settleAiQuota(
  weight: number,
  actualUsd: number,
  env: Env = process.env,
  now: Date = new Date(),
): Promise<void> {
  const budget = activeAiBudget(now, env);
  if (budget.limitMicro === 0) return;
  const spent = Number.isFinite(actualUsd) && actualUsd > 0 ? usdToMicro(actualUsd) : 0;
  const refund = weightToMicro(weight) - spent;
  if (refund < 0) {
    try {
      await createServiceClient().rpc("reserve_ai_budget", {
        p_bucket: budget.bucket,
        p_start: budget.startsAt,
        p_limit: PG_INT_MAX,
        p_amount: -refund,
      });
    } catch {
      // 더하지 못해도 계속한다
    }
    return;
  }
  if (refund < 1) return;
  try {
    await createServiceClient().rpc("settle_ai_budget", {
      p_bucket: budget.bucket,
      p_start: budget.startsAt,
      p_refund: refund,
    });
  } catch {
    // 돌려주지 못해도 계속한다
  }
}

/** 사이트 전체 카운터를 weight만큼 올리고, 상한 안이면 true. 넘으면 false (호출한 쪽이 무료 모드로 처리한다) */
export async function tryGlobalQuota(rule: RateRule, weight = 1): Promise<boolean> {
  if (rule.limit === 0) return false;
  const { data, error } = await createServiceClient().rpc("hit_rate_limit_weighted", {
    p_bucket: rule.bucket,
    p_key: "global",
    p_limit: rule.limit,
    p_window: `${rule.windowSeconds} seconds`,
    p_weight: weight,
  });
  if (error) throw new Error("hit_rate_limit_weighted 실패");
  return data === true;
}

/** 로그인 사용자별 횟수 제한. 키는 계정 번호를 바꾼 값(해시)이라 카운터에 계정 번호가 남지 않는다 */
export async function assertUserRate(rule: RateRule, userId: string) {
  const { data, error } = await createServiceClient().rpc("hit_rate_limit", {
    p_bucket: rule.bucket,
    p_key: `u:${hashUserId(userId)}`,
    p_limit: rule.limit,
    p_window: `${rule.windowSeconds} seconds`,
  });
  if (error) throw new Error("hit_rate_limit 실패");
  if (data !== true) {
    // 창 길이에 맞는 이름을 붙인다 (하루 창 = _daily, 그보다 짧으면 _hourly — 네트워크 기준 assertRateLimit과 같은 꼴)
    const span = rule.windowSeconds >= 86_400 ? "daily" : "hourly";
    throw new ApiError("RATE_LIMITED", { reason: `${rule.bucket}_${span}`, limit: rule.limit });
  }
}

export async function assertRateLimit(rule: RateRule, headers: Headers) {
  const key = requestIpHash(headers);
  if (!key) return;
  const { data, error } = await createServiceClient().rpc("hit_rate_limit", {
    p_bucket: rule.bucket,
    p_key: key,
    p_limit: rule.limit,
    p_window: `${rule.windowSeconds} seconds`,
  });
  if (error) throw new Error("hit_rate_limit 실패");
  if (data !== true) {
    throw new ApiError("RATE_LIMITED", { reason: `${rule.bucket}_hourly`, limit: rule.limit });
  }
}

/**
 * 질문 남용 경고 (DEC-072, 절대 규칙 9): 지시문 바꾸기·모델 판별로 거절된 질문을 같은 네트워크(로그인은 계정)별
 * 1시간 고정 창으로 센다. ABUSE_STRIKE_LIMIT번에 닿으면 그 창이 끝날 때까지 질문을 받지 않는다(RATE_LIMITED, reason abuse).
 * 경고 카운터에는 IP 해시·계정 해시만 남고 질문 글은 남지 않는다.
 */
export const ABUSE_STRIKE_RULE: RateRule = { bucket: "abuse", limit: 5, windowSeconds: 3600 };

/** 로그인 사용자는 계정 키만 본다 — 학교·회사 같은 공용 IP에서 다른 사람이 쌓은 경고로 막히지 않게. 비로그인은 IP 해시 */
function abuseKeys(headers: Headers, userId?: string | null): string[] {
  if (userId) return [`u:${hashUserId(userId)}`];
  const ip = requestIpHash(headers);
  return ip ? [ip] : [];
}

/** DB 함수와 같은 고정 창 시작 (date_bin(창, now(), '2000-01-01')) */
export function windowStartIso(windowSeconds: number, now: Date = new Date()): string {
  const origin = Date.UTC(2000, 0, 1);
  const w = windowSeconds * 1000;
  return new Date(origin + Math.floor((now.getTime() - origin) / w) * w).toISOString();
}

/** 거절된 질문 1건을 경고로 센다. 실패해도 거절 응답은 그대로 나간다 */
export async function recordAbuseStrike(headers: Headers, userId?: string | null): Promise<void> {
  const db = createServiceClient();
  for (const key of abuseKeys(headers, userId)) {
    try {
      // 한도를 크게 줘서 세기만 한다 — 막을지는 assertNotAbuseBlocked가 ABUSE_STRIKE_RULE.limit로 본다
      await db.rpc("hit_rate_limit", {
        p_bucket: ABUSE_STRIKE_RULE.bucket,
        p_key: key,
        p_limit: 1_000_000,
        p_window: `${ABUSE_STRIKE_RULE.windowSeconds} seconds`,
      });
    } catch {
      // 세지 못해도 계속한다
    }
  }
}

/** 경고가 한도에 닿은 네트워크·계정이면 질문을 받지 않는다 (카운터를 올리지 않고 읽기만 한다) */
export async function assertNotAbuseBlocked(headers: Headers, userId?: string | null) {
  const keys = abuseKeys(headers, userId);
  if (keys.length === 0) return;
  const { data, error } = await createServiceClient()
    .from("rate_limit_hits")
    .select("hits")
    .eq("bucket", ABUSE_STRIKE_RULE.bucket)
    .eq("window_start", windowStartIso(ABUSE_STRIKE_RULE.windowSeconds))
    .in("key_hash", keys);
  if (error) return; // 읽지 못하면 막지 않는다 (질문 1건·주간 비용 상한은 그대로 받는다)
  if ((data ?? []).some((r: { hits: number }) => r.hits >= ABUSE_STRIKE_RULE.limit)) {
    throw new ApiError("RATE_LIMITED", { reason: "abuse", limit: ABUSE_STRIKE_RULE.limit });
  }
}
