// POST /api/v1/matters/read — 사건 진행: 서류 사진 읽기 (F-016 AC2, DEC-053, API.md). 로그인 사용자 + 비로그인 체험(리뉴얼 화면, 2026-12-03).
// 비로그인 체험: 하루 질문 횟수를 다 썼는지·같은 네트워크 하루 체험 횟수·남용 검사를 먼저 거치고, 결과의 개인 이름은 "인물 A" 꼴로 바꿔 준다(저장 없음).
// 본문 { images, consent: { images: true, sensitive: true } } — 서류 분석(F-015)과 같은 검증·동의를 쓴다.
// 사진은 이 호출 한 번에만 모델로 가고 저장·로그하지 않는다. 결과도 여기서 저장하지 않는다 — 화면이 사건 자료에 합친 뒤 저장한다.
// 본인 사건의 정리라 서류에 적힌 이름은 결과에 남긴다(사용자 결정, DEC-053). 연락처·등록번호 꼴은 가린다.
// 결과 속 법령 조문·사건번호는 법제처 재조회로 확인된 것만 남고, 나머지는 가려진다 (절대 규칙 1). citations는 개수만 싣는다.
import { readMatterDocs } from "@/lib/ai/matter";
import { MATTER_READ_WEIGHT } from "@/lib/ai/models";
import { ApiError } from "@/lib/api/errors";
import { AI_NOTICE, ok } from "@/lib/api/respond";
import { readJson, withRoute } from "@/lib/api/route";
import { CASEFILE_LIMITS, parseReadRequest } from "@/lib/casefile/policy";
import { runMatterAi } from "@/lib/matters/ai-gate";
import { maskReadingNames } from "@/lib/matters/policy";
import { assertTrialTextAllowed, hitTrialRate, matterCaller } from "@/lib/matters/trial";
import { EVIDENCE_LIST_HEAD } from "@/lib/renewal/flow";

/** 사진 올리기 + 읽기 1회 (시간 한도 80초) + 서류 속 조문·사건번호 법제처 재조회 (시간 한도 25초) */
export const maxDuration = 120;

export const POST = withRoute(async (req, _ctx, scope) => {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > CASEFILE_LIMITS.maxTotalChars + 100_000) {
    throw new ApiError("VALIDATION_ERROR", { fields: ["images"], reason: "too_large" });
  }
  const body = await readJson<Record<string, unknown>>(req);
  // 비로그인은 본문에 trial: true(리뉴얼 화면)가 있을 때만 체험으로 받는다 — 없으면 전처럼 401
  const caller = await matterCaller(scope, req.headers, body?.trial === true);
  const { images, texts } = parseReadRequest(body);
  if (caller.trial) {
    // 유료 모델 전에 모든 글에 남용 검사를 건다 (절대 규칙 9). 파일 이름(확장자)은 브라우저가 보내는 값이라,
    // 이름과 상관없이 모든 글을 문서 기준(짧은 법률 무관 요청·분명한 지시문 바꾸기, 경고는 세지 않음)으로 먼저 본다.
    // 직접 적은 글(txt)은 증거 목록 머리말 앞 부분을 질문과 같은 기준(반복·코드 꼴·경고)으로 한 번 더 본다 —
    // 머리말로 시작하는 글(사연 없이 증거만 붙임)은 직접 적은 부분이 없다
    for (const t of texts) {
      await assertTrialTextAllowed(t.text, caller.owner, req.headers, { document: true });
      const at = t.text.indexOf(EVIDENCE_LIST_HEAD);
      const own = t.name === "txt" ? (at >= 0 ? t.text.slice(0, at) : t.text).trim() : "";
      if (own) await assertTrialTextAllowed(own, caller.owner, req.headers);
    }
    await hitTrialRate(caller.owner, req.headers);
  }
  const r = await runMatterAi(
    caller.user,
    MATTER_READ_WEIGHT,
    () => readMatterDocs({ images, texts }),
    { rateChecked: caller.trial },
  );
  const ai =
    r.skipped ??
    (r.out.ok ? { used: true as const } : { used: false as const, reason: r.out.reason });
  const done = !r.skipped && r.out.ok ? r.out : null;
  // 이름을 남기는 예외(DEC-053)는 로그인 계정 전용이다 — 체험 결과는 개인 이름을 바꿔서 내보낸다
  const reading = done?.reading
    ? caller.trial
      ? maskReadingNames(done.reading)
      : done.reading
    : null;
  const res = ok(
    { reading, citations: done?.citations ?? null, ai, notice: reading ? AI_NOTICE : null },
    scope.requestId,
  );
  res.headers.set("cache-control", "no-store");
  return res;
});
