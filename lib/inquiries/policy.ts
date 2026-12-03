// 질문(inquiry) 입력·확인 규칙 (F-001 AC2, F-007). 순수 함수 — DB·인증과 분리해 테스트한다.
import {
  ANON_TIER_FALLBACK,
  ARCHIVE_ANSWER_TIER,
  ARCHIVE_FOCUS_MAX,
  LOGIN_ONLY_TIERS,
  isTierId,
  type TierId,
} from "@/lib/ai/models";
import { ApiError } from "@/lib/api/errors";
import { ASSISTANT_ANSWER_TIER, isAssistantId, type AssistantId } from "@/lib/assistants/agents";
import { scanInput } from "@/lib/pii";
import { isCategoryKey, type CategoryKey } from "@/lib/procedure/categories";
import type { PiiFinding, SensitiveCategory } from "@/lib/pii";

/** 입력 최대 길이 — 임시 값. 확정은 OQ-API-01 */
/** 질문 한 건 글자 수 (2026-11-25 사용자 요청: 2,000 → 10,000 → 50,000자, 사실상 한도 없음). 긴 질문은 lib/ai/cost longInputAllowanceUsd로 상한을 늘려 준다 */
export const MAX_INPUT_CHARS = 50_000;

export type CreateRequest = {
  text: string;
  sensitiveConsent: boolean;
  parentInquiryId: string | null;
  /** 내 질문 기록에 남기기 (DEC-039). 로그인 사용자에게만 적용된다 */
  save: boolean;
  /** 첨부 자료 판독 정리 (F-017, DEC-058). 형식 검사·다시 거르기는 라우트가 lib/materials/policy parseStoredMaterials로 한다 */
  materials: unknown;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** POST /inquiries 본문 검증. 오류에는 필드 이름만 담고 입력 값은 담지 않는다. */
export function parseCreateRequest(body: unknown): CreateRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.text !== "string") throw new ApiError("VALIDATION_ERROR", { fields: ["text"] });
  if (b.sensitiveConsent !== undefined && typeof b.sensitiveConsent !== "boolean") {
    throw new ApiError("VALIDATION_ERROR", { fields: ["sensitiveConsent"] });
  }
  if (
    b.parentInquiryId !== undefined &&
    b.parentInquiryId !== null &&
    (typeof b.parentInquiryId !== "string" || !UUID.test(b.parentInquiryId))
  ) {
    throw new ApiError("VALIDATION_ERROR", { fields: ["parentInquiryId"] });
  }
  if (b.save !== undefined && typeof b.save !== "boolean") {
    throw new ApiError("VALIDATION_ERROR", { fields: ["save"] });
  }
  if (!b.text.trim()) throw new ApiError("EMPTY_INPUT");
  if (b.text.length > MAX_INPUT_CHARS) {
    throw new ApiError("VALIDATION_ERROR", {
      fields: ["text"],
      reason: "too_long",
      maxChars: MAX_INPUT_CHARS,
    });
  }
  return {
    text: b.text,
    sensitiveConsent: b.sensitiveConsent === true,
    parentInquiryId: typeof b.parentInquiryId === "string" ? b.parentInquiryId : null,
    save: b.save === true,
    materials: b.materials ?? null,
  };
}

// --- 비로그인 질문 횟수 (F-001 AC3, DEC-005, DEC-010, DEC-024) -----------------------------
/**
 * 비로그인 하루 질문 횟수 (이어 묻기 포함). 1회 = analyze 성공 1건. 한국 시간 0시에 다시 채운다 (DEC-024).
 * 10회 — DEC-055 (2026-11-25, 이전 5회). 화면 문구도 이 값을 쓴다. DB 함수는 이 값을 인자로 받는다
 */
export const ANON_QUESTION_LIMIT = 10;

/** 한국 시간(UTC+9, 서머타임 없음) 날짜 "YYYY-MM-DD" — DB의 (now() at time zone 'Asia/Seoul')::date와 같다 */
export function kstDay(now: number = Date.now()): string {
  return new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 저장된 횟수가 오늘 센 값일 때만 그대로, 다른 날(또는 센 적 없음)이면 0 */
export function questionsUsedToday(
  questionsUsed: number,
  quotaDay: string | null,
  now: number = Date.now(),
): number {
  return quotaDay === kstDay(now) ? questionsUsed : 0;
}
/** 같은 IP 해시의 24시간 비로그인 분석 상한 — 쿠키 삭제 남용 방지용 느슨한 상한 (PRD OQ-009) */
export const ANON_IP_DAILY_LIMIT = 100;
export const ANON_IP_WINDOW = "24 hours";
export const ANON_IP_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * 분석 잠금 (DEC-065): 같은 질문의 유료 분석이 새로고침·재접속으로 두 번 돌지 않게 한다.
 * 분석 라우트 한도(maxDuration 300초)보다 조금 길게 잡아, 서버가 중간에 죽어 풀지 못한 잠금도 이 시간이 지나면 풀린 것으로 본다.
 */
export const ANALYSIS_LOCK_MS = 320_000;

/** 잠금 시각이 비었거나 오래됐으면 새로 잡을 수 있다 (순수 규칙, 실제 잡기는 store.claimAnalysis의 조건부 update) */
export function lockExpired(startedAt: string | null, now: number = Date.now()): boolean {
  if (!startedAt) return true;
  const t = Date.parse(startedAt);
  return !Number.isFinite(t) || now - t >= ANALYSIS_LOCK_MS;
}
/** LOGIN_REQUIRED details.loginProviders — Google 로그인만 연다 (DEC-005, DEC-035) */
export const LOGIN_PROVIDERS = ["google"];

// --- 로그인 사용자 질문 횟수 (DEC-035) ---------------------------------------------------------
/**
 * Google 로그인 사용자 하루 질문 횟수 (이어 묻기 포함, 예시 질문 제외). 한국 시간 0시에 다시 센다.
 * 30회 — DEC-055 (2026-11-25, 이전 10회·DEC-035). 화면 문구도 이 값을 쓴다
 */
export const USER_QUESTION_LIMIT = 30;

/** 오늘(한국 시간) 0시 시각 ISO 문자열 — 로그인 사용자의 오늘 분석 수를 셀 때 쓴다 */
export function kstDayStartIso(now: number = Date.now()): string {
  return `${kstDay(now)}T00:00:00+09:00`;
}

/** 로그인 사용자가 오늘 한도를 다 썼으면 429 RATE_LIMITED(reason user_daily). 더 할 로그인이 없어 LOGIN_REQUIRED가 아니다 */
export function assertUserQuota(questionsUsed: number) {
  if (questionsUsed >= USER_QUESTION_LIMIT) {
    throw new ApiError("RATE_LIMITED", { reason: "user_daily", limit: USER_QUESTION_LIMIT });
  }
}

const loginRequired = () => new ApiError("LOGIN_REQUIRED", { loginProviders: LOGIN_PROVIDERS });

/** 질문 접수 전 검사: 이미 하루 ANON_QUESTION_LIMIT회를 썼으면 저장하지 않고 401 LOGIN_REQUIRED */
export function assertAnonQuota(questionsUsed: number) {
  if (questionsUsed >= ANON_QUESTION_LIMIT) throw loginRequired();
}

export type ConsumeResult = "ok" | "session_limit" | "ip_limit" | "unknown_session";

/** consume_anon_question(DB 함수) 결과 → 에러 */
export function assertConsumed(result: ConsumeResult) {
  if (result === "ok") return;
  if (result === "ip_limit") throw new ApiError("RATE_LIMITED", { reason: "anon_ip_daily" });
  throw loginRequired();
}

export type Quota = {
  anonymous: boolean;
  used: number | null;
  limit: number | null;
  remaining: number | null;
  loginRequired: boolean;
  /** 관리자 모드(DEC-024): 질문 횟수 제한 없음 */
  admin: boolean;
};

/** GET /me/quota. 오늘(한국 시간) 쓴 횟수 — 비로그인 ANON_QUESTION_LIMIT, Google 로그인 USER_QUESTION_LIMIT (DEC-035) */
export function quotaView(owner: Owner | null, questionsUsed: number): Quota {
  if (owner?.admin) {
    return {
      anonymous: owner.kind !== "user",
      used: null,
      limit: null,
      remaining: null,
      loginRequired: false,
      admin: true,
    };
  }
  if (owner?.kind === "user") {
    const used = Math.min(Math.max(questionsUsed, 0), USER_QUESTION_LIMIT);
    return {
      anonymous: false,
      used,
      limit: USER_QUESTION_LIMIT,
      remaining: USER_QUESTION_LIMIT - used,
      loginRequired: false,
      admin: false,
    };
  }
  const used = Math.min(Math.max(questionsUsed, 0), ANON_QUESTION_LIMIT);
  return {
    anonymous: true,
    used,
    limit: ANON_QUESTION_LIMIT,
    remaining: ANON_QUESTION_LIMIT - used,
    loginRequired: used >= ANON_QUESTION_LIMIT,
    admin: false,
  };
}

// --- 이어 묻기 (F-002 AC3, DEC-011) -------------------------------------------------
/** 앞선 질문은 같은 소유자(호출 전 getOwnedInquiry가 403)이고 분석이 끝난 것만 */
export function assertParentAnalyzed(parent: { status: string }) {
  if (parent.status !== "analyzed") {
    throw new ApiError("INVALID_STATE", { field: "parentInquiryId", reason: "not_analyzed" });
  }
}

/**
 * 민감정보(건강·범죄경력) 가능성이 있으면 저장 전에 별도 동의가 있어야 한다 (F-007 AC2, DATA_MODEL [PII-S]).
 * 동의가 없으면 아무것도 저장하지 않고 409 CONSENT_REQUIRED.
 */
export function assertSensitiveConsent(sensitive: SensitiveCategory[], consent: boolean) {
  if (sensitive.length && !consent) {
    throw new ApiError("CONSENT_REQUIRED", { kind: "sensitive_info", categories: sensitive });
  }
}

/**
 * admin: 관리자 모드(DEC-024, 비밀번호 쿠키) — 하루 질문 횟수·IP 상한을 받지 않는다.
 * 로그인 사용자의 anonSessionId: 같은 브라우저에서 로그인 전에 한 질문 — 로그인 뒤에도 계속 볼 수 있게 (DEC-035)
 */
export type Owner =
  | { kind: "user"; userId: string; anonSessionId?: string | null; admin?: boolean }
  | { kind: "anon"; anonSessionId: string; admin?: boolean };

/**
 * 내 질문 기록(DEC-039)에 남길지. 로그인 사용자가 켜고 보낸 질문만 — 관리자 모드·예시 질문은 브라우저에서
 * 기록 남기기가 켜져 있어도 서버가 다시 거른다 (DEC-035·039)
 */
export function savesToHistory(save: boolean, owner: Owner, isExample: boolean): boolean {
  // 2026-11-25 사용자 결정: 로그인한 본인이 관리자 모드로 시험한 질문도 본인 기록에 남긴다(다른 계정·비로그인에는 보이지 않는다)
  return save && owner.kind === "user" && !isExample;
}

/** 비로그인 횟수 제한을 받는 소유자인지 (관리자 모드는 제외) */
export const countsAnonQuota = (owner: Owner): owner is { kind: "anon"; anonSessionId: string } =>
  owner.kind === "anon" && owner.admin !== true;

/** 로그인해야 쓰는 답변 단계(Pro Max)를 쓸 수 있는 소유자인지 — 로그인 사용자와 관리자 모드 (DEC-078) */
export const canUseLoginTiers = (owner: Owner): boolean =>
  owner.kind === "user" || owner.admin === true;

/** 로그인 사용자 하루 횟수 제한을 받는 소유자인지 (관리자 모드는 제외, DEC-035) */
export const countsUserQuota = (owner: Owner): owner is { kind: "user"; userId: string } =>
  owner.kind === "user" && owner.admin !== true;

/**
 * 소유자 판단. 로그인 사용자는 user_id로, 비로그인은 같은 익명 세션이면서 아직 계정에 연결되지 않은 행만.
 * (로그인 후 이관은 OQ-DM-10)
 */
export function isOwner(
  row: { userId: string | null; anonSessionId: string | null },
  owner: Owner | null,
): boolean {
  if (!owner) return false;
  if (owner.kind === "user") {
    if (row.userId === owner.userId) return true;
    // 같은 브라우저에서 로그인 전에 한 질문(계정에 연결되지 않은 행)은 로그인 뒤에도 본인 것으로 본다
    return (
      row.userId === null && !!owner.anonSessionId && row.anonSessionId === owner.anonSessionId
    );
  }
  return row.userId === null && row.anonSessionId === owner.anonSessionId;
}

/** pii_findings jsonb 형태: 탐지 유형·개수 + 사용자 마스킹 확인 시각. 값은 저장하지 않는다. */
export type StoredPiiFindings = { findings: PiiFinding[]; confirmedAt: string | null };

export function initialPiiFindings(findings: PiiFinding[], now: Date): StoredPiiFindings {
  // 탐지된 것이 없으면 확인할 것도 없다
  return { findings, confirmedAt: findings.length ? null : now.toISOString() };
}

export type InquiryForCheck = {
  status: string;
  piiFindings: StoredPiiFindings;
};

/** 분석(F-002~) 전 검사: PII가 있었으면 사용자가 마스킹본을 확인해야 한다 → 422 PII_CONFIRMATION_REQUIRED */
export function assertReadyToAnalyze(inq: InquiryForCheck) {
  if (inq.piiFindings.findings.length && !inq.piiFindings.confirmedAt) {
    throw new ApiError("PII_CONFIRMATION_REQUIRED", {
      types: inq.piiFindings.findings.map((f) => f.type),
    });
  }
}

/** POST /inquiries/{id}/pii-confirmation 본문 */
export function parseConfirmation(body: unknown): { acceptMasked: true } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.acceptMasked !== true) {
    // false = 마스킹본을 받아들이지 않음 → 내용을 고쳐 새로 제출해야 한다
    throw new ApiError("VALIDATION_ERROR", {
      fields: ["acceptMasked"],
      reason: "resubmit_with_edits",
    });
  }
  return { acceptMasked: true };
}

// --- 분석 (P5, API.md 4.1 데모) ----------------------------------------------------
/** 분석할 수 있는 상태: 처음(draft)이나 실패 후 재시도(failed). 이미 분석했으면 다시 하지 않는다 (횟수 이중 차감 방지) */
export function assertAnalyzable(status: string) {
  if (status !== "draft" && status !== "failed") {
    throw new ApiError("INVALID_STATE", { status });
  }
}

/** 이어 묻기 맥락으로 넘길 직전 답변 요약 — 저장된 결과의 문단 본문만 이어 붙여 자른다 (F-002 AC3, DEC-011) */
export function answerSummary(response: unknown, maxChars = 600): string {
  const points = (response as { answer?: { points?: { text?: unknown }[] } } | null)?.answer
    ?.points;
  if (!Array.isArray(points)) return "";
  const text = points
    .map((p) => (typeof p?.text === "string" ? p.text : ""))
    .filter(Boolean)
    .join(" ");
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

/** 진행 단계 스트리밍 요청인가 (API.md 4.1: Accept: text/event-stream) */
export function wantsEventStream(req: Request): boolean {
  return (req.headers.get("accept") ?? "").includes("text/event-stream");
}

export type FinishResult =
  | { status: "ok"; resultId: string }
  | { status: "already_analyzed" | "unknown_inquiry" | "not_owner" | Exclude<ConsumeResult, "ok"> };

/** finish_demo_analysis(DB 함수) 결과 → 결과 ID 또는 에러 */
export function finishedResultId(r: FinishResult): string {
  if (r.status === "ok") return r.resultId;
  if (r.status === "already_analyzed") throw new ApiError("INVALID_STATE", { status: "analyzed" });
  if (r.status === "unknown_inquiry") throw new ApiError("NOT_FOUND");
  if (r.status === "not_owner") throw new ApiError("FORBIDDEN");
  assertConsumed(r.status);
  throw new ApiError("INTERNAL_ERROR");
}

// --- 도움 여부 피드백 (PRD 14, API.md POST /results/{id}/feedback) ------------------------
export const MAX_FEEDBACK_CHARS = 500;

/**
 * 피드백 본문. 의견은 원문을 저장하지 않고 마스킹본만 남긴다 (DEC-006). 민감정보로 보이는 의견은
 * 동의 절차가 없으므로 저장하지 않는다(도움 여부만 저장)
 */
export function parseFeedbackRequest(body: unknown): {
  helpful: boolean;
  commentMasked: string | null;
} {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.helpful !== "boolean")
    throw new ApiError("VALIDATION_ERROR", { fields: ["helpful"] });
  if (b.comment !== undefined && b.comment !== null && typeof b.comment !== "string") {
    throw new ApiError("VALIDATION_ERROR", { fields: ["comment"] });
  }
  const comment = typeof b.comment === "string" ? b.comment.trim() : "";
  if (comment.length > MAX_FEEDBACK_CHARS) {
    throw new ApiError("VALIDATION_ERROR", {
      fields: ["comment"],
      reason: "too_long",
      maxChars: MAX_FEEDBACK_CHARS,
    });
  }
  if (!comment) return { helpful: b.helpful, commentMasked: null };
  const scan = scanInput(comment);
  return { helpful: b.helpful, commentMasked: scan.sensitive.length > 0 ? null : scan.maskedText };
}

/**
 * POST /inquiries/{id}/analyze 본문 (DEC-028). 본문이 없으면 카테고리 없음.
 * category는 홈 카테고리 버튼의 정해진 값만 받는다 — 무료 판례 검색에 고정 검색어 하나를 더하는 데만 쓴다.
 */
export function parseAnalyzeRequest(raw: string): {
  category: CategoryKey | null;
  tier: TierId | null;
  deep: boolean;
  assistant: AssistantId | null;
  /** 판례 아카이브 질문창(DEC-070)에서 보낸 질문 — 답변 단계는 서버가 Light로 고정한다 */
  archive: boolean;
  /** 질문창에서 근거에 넣을 판례 일련번호 (archive일 때만, 최대 ARCHIVE_FOCUS_MAX) */
  focusCases: string[];
} {
  if (!raw.trim())
    return {
      category: null,
      tier: null,
      deep: false,
      assistant: null,
      archive: false,
      focusCases: [],
    };
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ApiError("VALIDATION_ERROR", { reason: "invalid_json" });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  // 답변 단계(DEC-036): 정해진 세 값만 받는다. 없으면 서버 기본값(Pro)
  const tier = b.tier ?? null;
  if (tier !== null && !isTierId(tier))
    throw new ApiError("VALIDATION_ERROR", { fields: ["tier"] });
  const category = b.category ?? null;
  if (category !== null && !isCategoryKey(category))
    throw new ApiError("VALIDATION_ERROR", { fields: ["category"] });
  // DeepSearch(DEC-038): 같은 비용 상한 안에서 근거를 더 넓게 넘겨 본다
  if (b.deep !== undefined && typeof b.deep !== "boolean")
    throw new ApiError("VALIDATION_ERROR", { fields: ["deep"] });
  // 분야별 비서(DEC-057): 정해진 세 값만. DB에 저장하지 않고 그 분석의 지시문·고정 근거에만 쓴다
  const assistant = b.assistant ?? null;
  if (assistant !== null && !isAssistantId(assistant))
    throw new ApiError("VALIDATION_ERROR", { fields: ["assistant"] });
  // 판례 아카이브 질문창(DEC-070): 참·거짓 하나와 법제처 판례 일련번호(숫자)만. 비서와 함께 쓰지 않는다
  if (b.archive !== undefined && typeof b.archive !== "boolean")
    throw new ApiError("VALIDATION_ERROR", { fields: ["archive"] });
  const archive = b.archive === true;
  const focus = b.focusCases ?? [];
  if (
    !Array.isArray(focus) ||
    focus.length > ARCHIVE_FOCUS_MAX ||
    !focus.every((v) => typeof v === "string" && /^\d{1,12}$/.test(v)) ||
    (focus.length > 0 && !archive) ||
    (archive && assistant !== null)
  )
    throw new ApiError("VALIDATION_ERROR", { fields: ["focusCases"] });
  return {
    category,
    tier,
    deep: b.deep === true,
    assistant,
    archive,
    focusCases: [...new Set(focus as string[])],
  };
}

/**
 * 이 분석의 답변 단계 (순수). 분야별 비서는 ASSISTANT_ANSWER_TIER(DEC-057), 판례 아카이브 질문창은 Light(DEC-070),
 * 그 밖에는 화면에서 고른 단계(없으면 tierOf가 기본값으로 바꾼다). 화면이 보낸 단계로 비서·질문창 단계를 바꿀 수 없다.
 * 로그인해야 쓰는 단계(LOGIN_ONLY_TIERS = Pro Max)를 비로그인 요청이 보내면 ANON_TIER_FALLBACK(Pro)으로 답한다 (DEC-078)
 */
export function answerTierFor(o: {
  assistant: boolean;
  archive: boolean;
  tier: TierId | null | undefined;
  /** 로그인해야 쓰는 단계를 쓸 수 있는 요청인지 (canUseLoginTiers) */
  loginTiers: boolean;
}): TierId | null {
  if (o.assistant) return ASSISTANT_ANSWER_TIER;
  if (o.archive) return ARCHIVE_ANSWER_TIER;
  if (o.tier && !o.loginTiers && LOGIN_ONLY_TIERS.includes(o.tier)) return ANON_TIER_FALLBACK;
  return o.tier ?? null;
}

/** 내 세션 이름 글자 수 상한 (DEC-073, DB check와 같다) */
export const SESSION_TITLE_MAX = 60;

/**
 * 내 세션 이름 (PATCH /me/inquiries/{id}). 빈 값은 null(이름 지우기 — 가린 질문 문장으로 돌아간다).
 * 이름·연락처 꼴은 저장 전에 가린다 (절대 규칙 4). 원문은 돌려주지도 남기지도 않는다.
 */
export function parseSessionTitle(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string") {
    throw new ApiError("VALIDATION_ERROR", { fields: ["title"], reason: "type" });
  }
  const t = v.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > SESSION_TITLE_MAX) {
    throw new ApiError("VALIDATION_ERROR", { fields: ["title"], reason: "too_long" });
  }
  return scanInput(t).maskedText.slice(0, SESSION_TITLE_MAX);
}
