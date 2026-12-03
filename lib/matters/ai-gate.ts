// 사건 진행 (F-016, DEC-053)의 AI 호출 앞뒤 절차를 한곳에 둔다 (server-only):
// 로그인 사용자별 하루 횟수 → 무료 모드·전체 예산 확인 → 호출 → 실제 쓴 금액으로 정산.
// Claude를 부르는 사건 진행 경로는 모두 이 함수를 거친다 (tryAiQuota 뒤에 settleAiQuota를 빠뜨리지 않게).
import "server-only";
import { aiMode } from "@/lib/ai/mode";
import { BUDGET_UNIT_USD } from "@/lib/ai/models";
import {
  COMPANY_DAILY_RATE,
  MATTER_AI_RATE,
  assertUserRate,
  settleAiQuota,
  tryAiQuota,
} from "@/lib/auth/rate-limit";
import type { MatterUser } from "./store";

/** 로그인 사용자별 하루 횟수 (관리자 모드 제외). 외부 API를 먼저 부르는 경로는 이것을 먼저 부르고 runMatterAi에 rateChecked를 넘긴다 */
export async function assertMatterAiRate(user: MatterUser) {
  if (!user.admin) await assertUserRate(MATTER_AI_RATE, user.userId);
}

/** 기업 조사 하루 횟수 (DEC-078, 관리자 모드 제외). 사건 진행 AI 하루 횟수보다 먼저 본다 — 넘었으면 그쪽 횟수를 쓰지 않게 */
export async function assertCompanyRate(user: MatterUser) {
  if (!user.admin) await assertUserRate(COMPANY_DAILY_RATE, user.userId);
}

export type AiSkipped = { used: false; reason: "free_mode" | "budget" };

/**
 * weight: 그 호출의 상한 금액을 예산 단위로 바꾼 값. run은 실제 쓴 금액(costUsd)을 함께 돌려준다.
 * run이 받은 noteCost로 모델 호출이 끝난 시점의 금액을 알려 두면, 그 뒤 예외로 끝나도(법률 무관 거절·검증 실패) 그 금액으로 정산한다.
 * 무료 모드이거나 예산이 없으면 run을 부르지 않고 이유만 돌려준다 (오류가 아니다).
 * 관리자 모드는 하루 횟수만 받지 않는다 — 금액 상한과 전체 예산은 그대로 받는다.
 */
export async function runMatterAi<T extends { costUsd: number }>(
  user: MatterUser,
  weight: number,
  run: (noteCost: (usd: number) => void) => Promise<T>,
  options: { rateChecked?: boolean } = {},
): Promise<{ skipped: AiSkipped } | { skipped: null; out: T }> {
  if (!options.rateChecked) await assertMatterAiRate(user);
  if (aiMode() === "free") return { skipped: { used: false, reason: "free_mode" } };
  if (!(await tryAiQuota(weight))) return { skipped: { used: false, reason: "budget" } };
  // 실제 금액을 모르는 채로 끝나면(예외) 잡아 둔 금액을 모두 쓴 것으로 친다 — 진행 중이던 호출·도구 요금이
  // 과금됐을 수 있는 몫을 돌려주지 않게. 정상으로 끝나면 run이 돌려준 실제 금액으로, 예외라도 run이 미리 알려 둔
  // 금액(noteCost)이 있으면 그 금액으로 정산한다
  const seen: { spent: number | null; noted: number | null } = { spent: null, noted: null };
  try {
    const out = await run((usd) => {
      seen.noted = usd;
    });
    seen.spent = out.costUsd;
    return { skipped: null, out };
  } finally {
    await settleAiQuota(weight, seen.spent ?? seen.noted ?? weight * BUDGET_UNIT_USD);
  }
}
