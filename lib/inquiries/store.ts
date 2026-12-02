import "server-only";

import { ApiError } from "@/lib/api/errors";
import type { RequestScope } from "@/lib/api/route";
import { ensureAnonSession, getAnonSessionId } from "@/lib/auth/anon";
import { isAdminRequest } from "@/lib/auth/admin-session";
import { getActor } from "@/lib/auth/server";
import type { MaterialReading } from "@/lib/materials/limits";
import { materialsContextLine } from "@/lib/materials/policy";
import type { InputScan, SensitiveCategory } from "@/lib/pii";
import { requestIpHash } from "@/lib/auth/ip";
import { createServiceClient } from "@/lib/supabase/server";
import { findExampleFor } from "@/lib/demo/policy";
import {
  ANON_IP_DAILY_LIMIT,
  ANON_IP_WINDOW,
  ANON_IP_WINDOW_MS,
  ANON_QUESTION_LIMIT,
  countsAnonQuota,
  kstDayStartIso,
  questionsUsedToday,
  savesToHistory,
  type ConsumeResult,
  type FinishResult,
  type Owner,
  type StoredPiiFindings,
  answerSummary,
  assertConsumed,
  finishedResultId,
  initialPiiFindings,
  isOwner,
  ANALYSIS_LOCK_MS,
} from "./policy";

export type { Owner } from "./policy";

// service_role로 쓰므로 소유권은 여기서 직접 확인한다 (RLS 우회 — DATA_MODEL 6절).

/**
 * 요청자. 로그인 사용자 우선, 아니면 익명 세션. create면 익명 세션을 새로 만든다.
 * 로그인 사용자에게는 이 브라우저의 기존 익명 세션(있으면)을 붙여 로그인 전 질문도 계속 보게 한다 — 새로 만들지는 않는다 (DEC-035)
 */
export async function resolveOwner(
  scope: RequestScope,
  opts: { create: boolean },
): Promise<Owner | null> {
  const actor = await getActor(scope);
  if (actor) {
    const owner: Owner = {
      kind: "user",
      userId: actor.userId,
      anonSessionId: await getAnonSessionId(),
    };
    return (await isAdminRequest()) ? { ...owner, admin: true } : owner;
  }
  const anonSessionId = opts.create ? await ensureAnonSession() : await getAnonSessionId();
  if (!anonSessionId) return null;
  return (await isAdminRequest())
    ? { kind: "anon", anonSessionId, admin: true }
    : { kind: "anon", anonSessionId };
}

export type InquiryRow = {
  id: string;
  user_id: string | null;
  anon_session_id: string | null;
  status: "draft" | "need_info" | "analyzed" | "failed";
  pii_findings: StoredPiiFindings;
  sensitive_consent_at: string | null;
  masked_text: string;
  parent_inquiry_id: string | null;
  /** 첨부 자료 판독 정리 (F-017, DEC-058). 읽는 쪽이 lib/materials readStoredMaterials로 형식을 확인한다 */
  materials?: unknown;
};

const SENSITIVE_PURPOSE = "법률 정보 분석을 위한 민감정보 처리";

/** 같은 질문을 다시 보내도 새로 분석하지 않는 시간 (DEC-072) */
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * 같은 요청자가 DUPLICATE_WINDOW_MS 안에 분석을 마친, 가린 문장이 똑같은 질문 (DEC-072 — 같은 글을 되풀이해 보내 토큰을 쓰는 것 막기).
 * 있으면 그 질문 번호. 비로그인은 세션, 로그인은 계정 기준이고, 이어 묻기는 앞 질문까지 같아야 한다
 */
export async function findRecentDuplicate(
  owner: Owner,
  maskedText: string,
  parentInquiryId: string | null = null,
): Promise<string | null> {
  let q = createServiceClient()
    .from("inquiries")
    .select("id")
    .eq("masked_text", maskedText)
    .eq("status", "analyzed")
    .gte("created_at", new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1);
  q =
    owner.kind === "user"
      ? q.eq("user_id", owner.userId)
      : q.eq("anon_session_id", owner.anonSessionId);
  // 이어 묻기는 같은 앞 질문에 단 것만 같은 질문으로 본다 ("그럼 어떻게 해요?"가 다른 흐름의 결과로 가지 않게)
  q = parentInquiryId
    ? q.eq("parent_inquiry_id", parentInquiryId)
    : q.is("parent_inquiry_id", null);
  const { data, error } = await q;
  if (error) return null; // 읽지 못하면 막지 않는다
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

/** 비로그인 세션이 오늘(한국 시간) 쓴 질문 수 (F-001 AC3, DEC-024). 세션이 없거나 다른 날 센 값이면 0 */
export async function getAnonQuestionsUsed(anonSessionId: string): Promise<number> {
  const { data, error } = await createServiceClient()
    .from("anon_sessions")
    .select("questions_used, quota_day")
    .eq("id", anonSessionId)
    .maybeSingle<{ questions_used: number; quota_day: string | null }>();
  if (error) throw new Error("anon_sessions 조회 실패");
  return data ? questionsUsedToday(data.questions_used, data.quota_day) : 0;
}

/**
 * 로그인 사용자가 오늘(한국 시간) 쓴 질문 수 (DEC-035) — 오늘 저장된 분석 결과 수. 예시 질문 재생(model "replay")은 세지 않는다.
 * 모델 호출 전 사전 검사용이라 같은 순간의 동시 요청은 한도를 조금 넘을 수 있다(질문 1건·주간 비용 상한은 그대로 받는다)
 */
export async function getUserQuestionsUsed(userId: string): Promise<number> {
  const { count, error } = await createServiceClient()
    .from("analysis_results")
    .select("id, inquiries!inner(user_id)", { count: "exact", head: true })
    .eq("inquiries.user_id", userId)
    .neq("model", "replay")
    .gte("created_at", kstDayStartIso());
  if (error) throw new Error("analysis_results 조회 실패");
  return count ?? 0;
}

/**
 * 로그인 사용자가 로그인 전에 같은 브라우저에서 만든 질문을 분석할 때, 분석 전에 그 행을 계정에 연결한다 (DEC-035).
 * 그래야 하루 한도(getUserQuestionsUsed는 user_id로 센다)를 피해 갈 수 없다. 이미 계정에 연결된 행은 건드리지 않는다
 */
export async function claimInquiryForUser(inquiryId: string, owner: Owner): Promise<void> {
  if (owner.kind !== "user" || !owner.anonSessionId) return;
  const { error } = await createServiceClient()
    .from("inquiries")
    .update({ user_id: owner.userId })
    .eq("id", inquiryId)
    .is("user_id", null)
    .eq("anon_session_id", owner.anonSessionId);
  if (error) throw new Error("inquiries 계정 연결 실패");
}

/** 비로그인 IP 해시 (원본 IP는 여기서 해시로만 바꾸고 버린다). production에서 솔트가 없으면 오류 */
const anonIpHash = (headers: Headers) => requestIpHash(headers);

/**
 * 모델을 부르기 전 IP 해시 24시간 상한 사전 검사 (DEC-010, 비용 남용 방지). 읽기만 한다 —
 * 최종 판정과 차감은 finishAnalysis(DB 함수 consume_anon_question)가 한다.
 */
export async function assertAnonIpAvailable(headers: Headers) {
  const ipHash = anonIpHash(headers);
  if (!ipHash) return;
  const since = new Date(Date.now() - ANON_IP_WINDOW_MS).toISOString();
  const { count, error } = await createServiceClient()
    .from("anon_usage")
    .select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash)
    .gt("used_at", since);
  if (error) throw new Error("anon_usage 조회 실패");
  if ((count ?? 0) >= ANON_IP_DAILY_LIMIT) assertConsumed("ip_limit");
}

/** 마스킹본만 저장한다. 원문은 인자로도 받지 않는다 (DEC-006). */
export async function createInquiry(
  owner: Owner,
  scan: InputScan,
  sensitiveConsent: boolean,
  parentInquiryId: string | null = null,
  save = false,
  attached: { materials: MaterialReading[]; sensitive: SensitiveCategory[] } = {
    materials: [],
    sensitive: [],
  },
) {
  const db = createServiceClient();
  const now = new Date();
  // 첨부 자료(DEC-058)에서 찾은 민감정보 범주도 함께 동의 기록에 남긴다
  const sensitive = [...new Set([...scan.sensitive, ...attached.sensitive])];
  const consentAt = sensitive.length && sensitiveConsent ? now.toISOString() : null;
  const { data, error } = await db
    .from("inquiries")
    .insert({
      user_id: owner.kind === "user" ? owner.userId : null,
      anon_session_id: owner.kind === "anon" ? owner.anonSessionId : null,
      masked_text: scan.maskedText,
      pii_findings: initialPiiFindings(scan.findings, now),
      sensitive_consent_at: consentAt,
      parent_inquiry_id: parentInquiryId,
      // 가린 자료 정리만 (사진·판독 원문은 저장하지 않는다, DEC-058)
      ...(attached.materials.length > 0 && { materials: attached.materials }),
      status: "draft",
      // 내 질문 기록(DEC-039): 로그인 사용자만. 비로그인·관리자 모드·예시 질문은 남기지 않는다
      ...(savesToHistory(
        save,
        owner,
        findExampleFor(scan.maskedText, attached.materials) !== null,
      ) && { saved: true }),
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) throw new Error("inquiries 저장 실패");

  // 로그인 사용자의 민감정보 동의는 consents에도 남긴다 (철회·감사용). 비로그인은 inquiry의 시각만 남는다
  if (consentAt && owner.kind === "user") {
    const { error: consentError } = await db.from("consents").insert({
      user_id: owner.userId,
      kind: "sensitive_info",
      subject_id: data.id,
      purpose: SENSITIVE_PURPOSE,
      items: sensitive,
      granted_at: consentAt,
    });
    if (consentError) {
      await db.from("inquiries").delete().eq("id", data.id);
      throw new Error("consents 저장 실패");
    }
  }
  return { id: data.id, status: "draft" as const };
}

/** 소유자만 읽는다. 없으면 404, 남의 것이면 403 (API.md 3절). */
export async function getOwnedInquiry(id: string, owner: Owner | null): Promise<InquiryRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError("NOT_FOUND");
  const { data, error } = await createServiceClient()
    .from("inquiries")
    .select(
      "id, user_id, anon_session_id, status, pii_findings, sensitive_consent_at, masked_text, parent_inquiry_id, materials",
    )
    .eq("id", id)
    .maybeSingle<InquiryRow>();
  if (error) throw new Error("inquiries 조회 실패");
  if (!data) throw new ApiError("NOT_FOUND");
  if (!isOwner({ userId: data.user_id, anonSessionId: data.anon_session_id }, owner)) {
    throw new ApiError("FORBIDDEN");
  }
  return data;
}

export async function markPiiConfirmed(row: InquiryRow) {
  const piiFindings: StoredPiiFindings = {
    findings: row.pii_findings.findings,
    confirmedAt: row.pii_findings.confirmedAt ?? new Date().toISOString(),
  };
  const { error } = await createServiceClient()
    .from("inquiries")
    .update({ pii_findings: piiFindings })
    .eq("id", row.id);
  if (error) throw new Error("inquiries 갱신 실패");
}

/**
 * 이어 묻기 맥락: 앞선 질문 사슬을 거슬러 올라가 최근 3개(오래된 것부터)의 마스킹본과 답변 요약 (F-002 AC3, DEC-011).
 * 소유자가 다른 행을 만나면 멈춘다 (생성 시 확인하지만 한 번 더).
 */
export async function loadFollowupContext(
  parentId: string | null,
  owner: Owner,
  maxTurns = 3,
): Promise<{ question: string; answer: string }[]> {
  const db = createServiceClient();
  const turns: { question: string; answer: string }[] = [];
  let next = parentId;
  while (next && turns.length < maxTurns) {
    const { data, error } = await db
      .from("inquiries")
      .select("id, user_id, anon_session_id, masked_text, parent_inquiry_id, materials")
      .eq("id", next)
      .maybeSingle<{
        id: string;
        user_id: string | null;
        anon_session_id: string | null;
        masked_text: string;
        parent_inquiry_id: string | null;
        materials: unknown;
      }>();
    if (error) throw new Error("inquiries 조회 실패");
    if (!data || !isOwner({ userId: data.user_id, anonSessionId: data.anon_session_id }, owner)) {
      break;
    }
    const { data: result, error: resultError } = await db
      .from("analysis_results")
      .select("response")
      .eq("inquiry_id", data.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<{ response: unknown }>();
    if (resultError) throw new Error("analysis_results 조회 실패");
    // 앞선 질문에 붙인 자료(DEC-058)는 한 줄 요약으로 함께 넘긴다
    const attachedLine = materialsContextLine(data.materials);
    turns.unshift({
      question: attachedLine
        ? `${data.masked_text}
${attachedLine}`
        : data.masked_text,
      answer: answerSummary(result?.response),
    });
    next = data.parent_inquiry_id;
  }
  return turns;
}

export type FinishAnalysisInput = {
  inquiryId: string;
  result: { outcome: "grounded" | "no_result_in_scope" } & Record<string, unknown>;
  model: string;
  promptVersion: string;
  usage: { inputTokens: number; outputTokens: number };
  latencyMs: number;
  stats: { total: number; removed: number };
  citations: {
    kind: "statute" | "case";
    claimedRef: string;
    status: "verified" | "unverified" | "removed";
    source: "law_open_api_live";
    sourceRef: string;
    quote: string | null;
  }[];
};

/**
 * 분석 마무리 — 비로그인 횟수 차감·결과 저장·인용 저장·analyzed 전환을 DB 함수 finish_demo_analysis 한 트랜잭션으로
 * (DEC-010, F-005). 같은 질문의 동시 요청은 행 잠금으로 직렬화돼 한 번만 차감되고, 저장이 실패하면 차감도 되돌아간다.
 * 판례 본문은 담지 않는다 — 결과의 인용 구절은 60자 이내 (DEC-007).
 */
export async function finishAnalysis(
  input: FinishAnalysisInput,
  owner: Owner,
  headers: Headers,
  /** 예시 질문 재생(DEC-027)은 false — 저장만 하고 비로그인 하루 횟수·IP 상한을 차감하지 않는다 */
  opts: { consumeAnonQuota?: boolean } = {},
): Promise<string> {
  // 관리자 모드(DEC-024)·예시 재생(DEC-027)은 횟수를 차감하지 않는다 — 소유권은 라우트가 getOwnedInquiry로 이미 확인했다
  const consume = countsAnonQuota(owner) && opts.consumeAnonQuota !== false;
  const { data, error } = await createServiceClient().rpc("finish_demo_analysis", {
    p_inquiry: input.inquiryId,
    p_anon_session: consume ? owner.anonSessionId : null,
    p_ip_hash: consume ? anonIpHash(headers) : null,
    p_session_limit: ANON_QUESTION_LIMIT,
    p_ip_limit: ANON_IP_DAILY_LIMIT,
    p_window: ANON_IP_WINDOW,
    p_response: input.result,
    p_outcome: input.result.outcome,
    p_model: input.model,
    p_prompt_version: input.promptVersion,
    p_tokens_in: input.usage.inputTokens,
    p_tokens_out: input.usage.outputTokens,
    p_latency_ms: input.latencyMs,
    p_citations_total: input.stats.total,
    p_citations_removed: input.stats.removed,
    p_citations: input.citations.map((c) => ({
      kind: c.kind,
      claimed_ref: c.claimedRef,
      status: c.status,
      source: c.source,
      source_ref: c.sourceRef,
      quote: c.quote,
    })),
  });
  if (error) throw new Error("finish_demo_analysis 실패");
  return finishedResultId(data as FinishResult);
}

/**
 * 비로그인 하루 질문 1회를 직접 쓴다 — 질문 행이 없는 경로(리뉴얼 화면 체험의 쟁점 정리)용.
 * 분석 경로는 이것을 쓰지 않고 finishAnalysis가 결과 저장과 한 트랜잭션으로 차감한다.
 */
export async function consumeAnonQuestion(
  anonSessionId: string,
  headers: Headers,
): Promise<ConsumeResult> {
  const { data, error } = await createServiceClient().rpc("consume_anon_question", {
    p_session: anonSessionId,
    p_ip_hash: anonIpHash(headers),
    p_session_limit: ANON_QUESTION_LIMIT,
    p_ip_limit: ANON_IP_DAILY_LIMIT,
    p_window: ANON_IP_WINDOW,
  });
  if (error || typeof data !== "string") throw new Error("consume_anon_question 실패");
  return data as ConsumeResult;
}

/** 분석 실패 표시 (재시도 허용). 실패 처리 중 오류는 원래 오류를 가리지 않게 삼킨다 */
/**
 * 분석 잠금 잡기 (DEC-065). 비어 있거나 ANALYSIS_LOCK_MS보다 오래된 잠금만 한 번의 조건부 update로 잡는다 — 동시에 두 요청이 와도 하나만 잡는다.
 * 잡았으면 true, 다른 요청이 분석 중이면 false. 잠금 컬럼이 아직 없는 DB(마이그레이션 전)에서는 잠금 없이 지금처럼 분석한다.
 */
export async function claimAnalysis(inquiryId: string): Promise<boolean> {
  const now = new Date();
  const stale = new Date(now.getTime() - ANALYSIS_LOCK_MS).toISOString();
  const { data, error } = await createServiceClient()
    .from("inquiries")
    .update({ analysis_started_at: now.toISOString() })
    .eq("id", inquiryId)
    .in("status", ["draft", "failed"])
    .or(`analysis_started_at.is.null,analysis_started_at.lt.${stale}`)
    .select("id");
  if (error) {
    // 잠금 컬럼이 아직 없는 DB(마이그레이션 전)만 잠금 없이 연다. 그 밖의 DB 오류는 올려 분석을 시작하지 않는다
    if (error.code === "42703" || error.code === "PGRST204") return true;
    throw new Error("claimAnalysis 실패");
  }
  return (data ?? []).length > 0;
}

export async function markInquiryFailed(inquiryId: string) {
  try {
    // 같은 질문의 다른 요청이 이미 analyzed로 마쳤으면 덮어쓰지 않는다. 잠금을 풀어 바로 다시 시도할 수 있게 한다 (DEC-065)
    await createServiceClient()
      .from("inquiries")
      .update({ status: "failed", analysis_started_at: null })
      .eq("id", inquiryId)
      .neq("status", "analyzed");
  } catch {
    // 원래 오류를 그대로 올린다
  }
}

/** 질문의 최신 분석 결과 (GET /inquiries/{id}/result). 검증을 통과해 저장된 결과만 있다 (F-005) */
export async function getLatestResult(
  inquiryId: string,
): Promise<{ id: string; response: unknown } | null> {
  const { data, error } = await createServiceClient()
    .from("analysis_results")
    .select("id, response")
    .eq("inquiry_id", inquiryId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string; response: unknown }>();
  if (error) throw new Error("analysis_results 조회 실패");
  return data;
}

/** 분석 결과의 소유자 확인 (피드백). 없으면 404, 남의 것이면 403 */
export async function getOwnedResultId(resultId: string, owner: Owner | null): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(resultId)) throw new ApiError("NOT_FOUND");
  const { data, error } = await createServiceClient()
    .from("analysis_results")
    .select("id, inquiries!inner(user_id, anon_session_id)")
    .eq("id", resultId)
    .maybeSingle<{
      id: string;
      inquiries: { user_id: string | null; anon_session_id: string | null };
    }>();
  if (error) throw new Error("analysis_results 조회 실패");
  if (!data) throw new ApiError("NOT_FOUND");
  const inq = data.inquiries;
  if (!isOwner({ userId: inq.user_id, anonSessionId: inq.anon_session_id }, owner)) {
    throw new ApiError("FORBIDDEN");
  }
  return data.id;
}

/** 결과마다 1건 — 다시 보내면 덮어쓴다 (result_feedback_result_idx). 의견은 마스킹본만 */
export async function saveFeedback(
  resultId: string,
  owner: Owner,
  helpful: boolean,
  commentMasked: string | null,
) {
  const { error } = await createServiceClient()
    .from("result_feedback")
    .upsert(
      {
        result_id: resultId,
        user_id: owner.kind === "user" ? owner.userId : null,
        helpful,
        comment_masked: commentMasked,
      },
      { onConflict: "result_id" },
    );
  if (error) throw new Error("result_feedback 저장 실패");
}

/**
 * 비로그인 내 기록 삭제 (PRD 9.2, DEC-018 제안). DB 함수가 질문·결과·인용·피드백을 지우고 감사 로그를 남긴다.
 * 질문 횟수(anon_sessions·anon_usage)는 남겨 되살아나지 않게 한다. 지운 질문 수를 돌려준다
 */
export async function deleteAnonData(anonSessionId: string, headers: Headers): Promise<number> {
  const { data, error } = await createServiceClient().rpc("delete_anon_data", {
    p_session: anonSessionId,
    p_ip_hash: anonIpHash(headers),
  });
  if (error || typeof data !== "number") throw new Error("delete_anon_data 실패");
  return Math.max(data, 0);
}

/** 로그인 사용자 삭제 요청 접수 (처리는 OQ-DM-03 확정 후). 데모는 로그인을 열지 않는다 (DEC-016) */
export async function requestUserDeletion(userId: string): Promise<string> {
  const { data, error } = await createServiceClient()
    .from("deletion_requests")
    .insert({ user_id: userId, scope: { all: true } })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) throw new Error("deletion_requests 저장 실패");
  return data.id;
}

export type SavedInquiry = {
  id: string;
  maskedText: string;
  status: InquiryRow["status"];
  createdAt: string;
  followup: boolean;
  /** 사용자가 바꾼 세션 이름 (DEC-073, 마스킹본). 없으면 null — 화면은 가린 질문 문장을 보인다 */
  title: string | null;
};

/** 내 세션에 싣는 남긴 질문 수 (최근 것부터). 화면이 한 페이지 10개씩 나눠 보인다 (DEC-056 ③, 이전 50) */
export const SAVED_LIST_LIMIT = 200;

type SavedRow = {
  id: string;
  masked_text: string;
  status: InquiryRow["status"];
  created_at: string;
  parent_inquiry_id: string | null;
  session_title?: string | null;
};

/** 없는 열(마이그레이션 적용 전)을 고른 오류 — Postgres undefined_column */
const missingColumn = (e: { code?: string } | null) => e?.code === "42703";

/** 내 질문 기록 (DEC-039): 로그인 사용자가 남기기로 한 질문, 최근 것부터 SAVED_LIST_LIMIT건. 마스킹본만 돌려준다 */
export async function listSavedInquiries(userId: string): Promise<SavedInquiry[]> {
  const query = (cols: string) =>
    createServiceClient()
      .from("inquiries")
      .select(cols)
      .eq("user_id", userId)
      .eq("saved", true)
      .order("created_at", { ascending: false })
      .limit(SAVED_LIST_LIMIT)
      .returns<SavedRow[]>();
  const base = "id, masked_text, status, created_at, parent_inquiry_id";
  let { data, error } = await query(`${base}, session_title`);
  // 세션 이름 열(마이그레이션 20261126194918)을 적용하기 전 DB에서도 목록은 보이게 한다
  if (missingColumn(error)) ({ data, error } = await query(base));
  if (error) throw new Error("inquiries 조회 실패");
  return (data ?? []).map((r) => ({
    id: r.id,
    maskedText: r.masked_text,
    status: r.status,
    createdAt: r.created_at,
    followup: r.parent_inquiry_id !== null,
    title: r.session_title ?? null,
  }));
}

/** 내 세션 이름 바꾸기 (DEC-073). 본인이 남긴 질문만 — 없거나 남의 것이면 404 */
export async function renameSavedInquiry(
  userId: string,
  id: string,
  title: string | null,
): Promise<void> {
  const { data, error } = await createServiceClient()
    .from("inquiries")
    .update({ session_title: title })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("saved", true)
    .select("id");
  if (error) throw new Error("inquiries 저장 실패");
  if ((data ?? []).length === 0) throw new ApiError("NOT_FOUND");
}

/**
 * 내 세션에서 빼기 (DEC-073). 질문·결과는 지우지 않고 '기록에 남기기'만 끈다 — 하루 질문 횟수는 오늘 분석 수로 세므로
 * 행을 지우면 횟수가 되살아난다. 기록을 모두 지우는 길은 마이페이지 '내 기록 삭제'(DELETE /me/data)다.
 */
export async function unsaveInquiry(userId: string, id: string): Promise<void> {
  const { data, error } = await createServiceClient()
    .from("inquiries")
    .update({ saved: false })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("saved", true)
    .select("id");
  if (error) throw new Error("inquiries 저장 실패");
  if ((data ?? []).length === 0) throw new ApiError("NOT_FOUND");
}
