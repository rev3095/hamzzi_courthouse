"use client";
// 리뉴얼 홈(베타, 2026-12-03 사용자 결정): 대화창 없이 곧바로 시작한다.
// ① 민사·형사(하나 또는 둘 다) ② 원고·피고(한쪽만) → 자동으로 진행 방향을 정한다.
//   원고: 사실관계 적기 + 증거 → 시간축·사건 정리 → 내용증명부터 문서 작성(이미 보낸 문서는 건너뛰기)
//   피고: 받은 문서·자료 올리기(압축은 이 기기에서 풀기) → 읽고 정리 → 쟁점·대응 → 답변 문서 작성
// AI는 기존 사건 진행 경로만 쓴다(읽기 /matters/read, 쟁점 정리 /matters/issues — 모두 Haiku, 횟수·예산 규칙 그대로).
// 새 AI 경로를 만들지 않는다. 로그인하면 사건 자료가 내 계정의 사건으로 저장돼 기존 '사건' 화면에서도 보인다.
// 로그인하지 않으면 체험이다(2026-12-03 사용자 결정): 서버·브라우저 저장소 어디에도 저장하지 않고 화면 메모리에만 두며,
// 개인 이름은 서버가 "인물 A" 꼴로 바꿔 준다 (이름을 남기는 예외는 로그인 계정 전용 — 절대 규칙 4).
import { useCallback, useEffect, useRef, useState } from "react";
import type { DeepPlan } from "@/lib/ai/deep-policy";
import { isSignedIn } from "@/lib/client/api";
import { GOOGLE_LOGIN_ENABLED, signInWithGoogle } from "@/lib/client/login";
import {
  aiSkipText,
  createMatter,
  getMatter,
  matterErrorText,
  organizeIssues,
  readMatterDocs,
  saveMatter,
} from "@/lib/client/matters";
import {
  MATTER_LIMITS,
  composeIssueText,
  emptyMatter,
  mergeReading,
  newId,
  type MatterData,
} from "@/lib/matters/model";
import { maskNamesOf } from "@/lib/matters/policy";
import {
  EMPTY_SETUP,
  SIDES,
  SIDE_HINT,
  TRACKS,
  TRACK_HINT,
  TRACK_LABEL,
  evidenceListText,
  isReady,
  matterTitleOf,
  mySideOf,
  sideName,
  toggleTrack,
  trackName,
  type Setup,
  type Side,
  type StepState,
  type Track,
} from "@/lib/renewal/flow";
import { FILE_KIND_LABEL } from "@/lib/renewal/files";
import { RENEWAL_EXAMPLES, type RenewalExample } from "@/lib/renewal/examples";
import { SAMPLE_NOTICE } from "@/lib/renewal/sample";
import { PhotoConsent } from "../ask/PhotoConsent";
import { Modal } from "../Modal";
import { useQuota } from "../useQuota";
import type { DocMark } from "@/lib/renewal/marks";
import { legacyPlanFits, planFits, planKey } from "@/lib/renewal/plan-fit";
import type { BoardTab } from "./RenewalBoard";
import { RenewalDesk } from "./RenewalDesk";
import { RenewalIntake } from "./RenewalIntake";
import { forgetCase, readCases, rememberCase, type LocalCase } from "./store";
import { BTN, BTN_GHOST, BTN_MAIN, CARD, H1, LEAD } from "./ui";
import { fitsOneRead, pdfTooLarge, readableOf, useIntake, withNarrative } from "./useIntake";

type Phase = "setup" | "intake" | "board";
type Case = {
  id: string | null;
  title: string;
  setup: { tracks: Track[]; side: Side };
  data: MatterData;
  plan: DeepPlan | null;
  unknowns: string[];
  /** 정리판을 받을 때의 쟁점 id (번호 순서) */
  planFor?: string[];
  /** 쟁점이 이 화면 밖에서 바뀌어 정리판을 뺐다 */
  planStale?: boolean;
  steps: Record<string, StepState>;
  done: string[];
  sample: boolean;
  /** 받은 서류 위의 쟁점 표시 (가상 예시) */
  marks?: readonly DocMark[];
  /** 로그인하지 않은 체험 — 저장하지 않는다 */
  trial: boolean;
};

/** 체험에서 더 올 수 있는 거절 (하루 횟수·남용 검사) */
function errorText(code: string, reason?: unknown): string {
  if (code === "LOGIN_REQUIRED") {
    return "오늘 로그인 없이 쓸 수 있는 횟수를 다 썼어요. 로그인하면 이어서 쓸 수 있어요.";
  }
  if (code === "RATE_LIMITED" && reason !== "matter_ai_daily") {
    return "로그인 없이 해 볼 수 있는 횟수를 다 썼거나 요청이 많아요. 시간이 지난 뒤 다시 하거나 로그인해 주세요.";
  }
  if (code === "OFF_TOPIC") return "법률 문제와 관련된 사실관계를 적어 주세요.";
  if (code === "REPETITIVE_INPUT") return "같은 내용이 되풀이돼 있어요. 겹치는 부분을 지워 주세요.";
  return matterErrorText(code, reason);
}

const check = (on: boolean) =>
  `rounded-card flex min-h-[76px] cursor-pointer items-start gap-3 border-2 bg-white p-4 text-left transition ${
    on ? "border-ink shadow-sm" : "border-line hover:border-ink/40"
  }`;
const box = (on: boolean, round: boolean) =>
  `mt-0.5 flex size-6 shrink-0 items-center justify-center border-2 text-[14px] font-black ${
    round ? "rounded-full" : "rounded-[6px]"
  } ${on ? "border-ink bg-ink text-white" : "border-line bg-white text-transparent"}`;

export function RenewalHome() {
  const quota = useQuota();
  const signedIn = isSignedIn(quota);
  const [phase, setPhase] = useState<Phase>("setup");
  const [setup, setSetup] = useState<Setup>(EMPTY_SETUP);
  const [narrative, setNarrative] = useState("");
  const intake = useIntake();
  const [current, setCurrent] = useState<Case | null>(null);
  const [tab, setTab] = useState<BoardTab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<"consent" | null>(null);
  const [issuesBusy, setIssuesBusy] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [recent, setRecent] = useState<LocalCase[]>([]);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "failed" | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // 이 기기에 기억해 둔 사건 목록은 그린 뒤에 읽는다 (서버 그림과 어긋나지 않게)
    const t = setTimeout(() => setRecent(readCases()), 0);
    return () => clearTimeout(t);
  }, []);

  const remember = useCallback((c: Case) => {
    if (!c.id || c.sample) return;
    rememberCase({
      id: c.id,
      tracks: c.setup.tracks,
      side: c.setup.side,
      steps: c.steps,
      done: c.done,
      plan: c.plan,
      unknowns: c.unknowns,
      planFor: c.planFor,
      planStale: c.planStale,
      at: new Date().toISOString(),
    });
    setRecent(readCases());
  }, []);

  /** 사건 자료가 바뀌면 잠깐 뒤 계정에 저장한다 */
  const queueSave = useCallback((id: string, data: MatterData) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saving");
    saveTimer.current = setTimeout(async () => {
      const r = await saveMatter(id, { data });
      setSaveState(r.ok ? "saved" : "failed");
    }, 1_200);
  }, []);
  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const patch = (fn: (c: Case) => Case, save = false) =>
    setCurrent((c) => {
      if (!c) return c;
      const next = fn(c);
      if (next.id && !next.sample) {
        if (save) queueSave(next.id, next.data);
        remember(next);
      }
      return next;
    });

  const start = () => {
    if (!isReady(setup)) return;
    setError(null);
    setPhase("intake");
    window.scrollTo({ top: 0 });
  };

  const openExample = (ex: RenewalExample) => {
    setCurrent({
      id: null,
      title: SAMPLE_NOTICE,
      setup: ex.setup,
      data: ex.data,
      plan: ex.plan,
      marks: ex.marks,
      unknowns: [],
      steps: {},
      done: [],
      sample: true,
      trial: false,
    });
    setTab(ex.setup.side === "plaintiff" ? "timeline" : "issues");
    setPhase("board");
    window.scrollTo({ top: 0 });
  };

  const openRecent = async (c: LocalCase) => {
    setBusy("사건을 불러오는 중…");
    setError(null);
    const r = await getMatter(c.id);
    setBusy(null);
    if (!r.ok) {
      if (r.error.code === "NOT_FOUND") {
        forgetCase(c.id);
        setRecent(readCases());
      }
      setError(matterErrorText(r.error.code, r.error.details?.reason));
      return;
    }
    // 정리판은 쟁점을 번호로 가리킨다 — 다른 화면에서 쟁점이 바뀌었으면 쓰지 않는다 (lib/renewal/plan-fit.ts)
    const issues = r.data.data.issues;
    const tied = !!c.plan || c.unknowns.length > 0;
    const fits =
      !tied || (c.planFor ? planFits(c.planFor, issues) : legacyPlanFits(c.at, r.data.updatedAt));
    const next: Case = {
      id: c.id,
      title: r.data.title,
      setup: { tracks: c.tracks, side: c.side },
      data: r.data.data,
      plan: fits ? c.plan : null,
      unknowns: fits ? c.unknowns : [],
      planFor: tied && fits ? (c.planFor ?? planKey(issues)) : undefined,
      planStale: !fits || (c.planStale === true && issues.some((i) => i.byAi)),
      steps: c.steps,
      done: c.done,
      sample: false,
      trial: false,
    };
    setCurrent(next);
    if (next.planFor !== c.planFor || next.planStale !== (c.planStale === true)) remember(next);
    setTab("overview");
    setPhase("board");
  };

  const submit = () => {
    setError(null);
    if (!fitsOneRead(narrative, readableOf(intake.items))) {
      return setError(
        "적은 글과 함께 보낼 때는 사진·PDF를 하나 덜 올릴 수 있어요. 자료를 하나 빼 주세요.",
      );
    }
    if (pdfTooLarge(readableOf(intake.items))) {
      return setError("PDF가 너무 커요. 쪽 수를 줄이거나 나눠서 올려 주세요.");
    }
    setModal("consent");
  };

  /** 동의 뒤: 판독 1회(Haiku) → (로그인했으면) 사건 만들기 → 정리판 */
  const organize = async () => {
    if (!isReady(setup)) return;
    setModal(null);
    setBusy("자료를 읽고 정리하는 중…");
    const ready = intake.items.filter((i) => i.prepared);
    const list = evidenceListText(
      ready.map((i) => ({
        kind: i.evidence?.kind ?? FILE_KIND_LABEL[i.kind],
        note: i.evidence?.note ?? "",
      })),
    );
    const read = await readMatterDocs(
      withNarrative(
        narrative,
        list,
        ready.map((i) => i.prepared!),
      ),
      { trial: !signedIn },
    );
    if (!read.ok) {
      setBusy(null);
      return setError(errorText(read.error.code, read.error.details?.reason));
    }
    if (!read.data.reading) {
      setBusy(null);
      return setError(aiSkipText(read.data.ai.used ? "model_failed" : read.data.ai.reason));
    }
    let data = mergeReading(
      { ...emptyMatter(), mySide: mySideOf(setup.side) },
      read.data.reading,
      0,
    );
    // 원고 쪽: 붙인 증거를 설명과 함께 자료 목록에 남긴다 (파일 원본은 남기지 않는다)
    const now = new Date().toISOString();
    const evidence = ready
      .filter((i) => i.evidence)
      .map((i) => ({
        id: newId(),
        title: (i.evidence!.note || i.evidence!.kind).slice(0, MATTER_LIMITS.short),
        type: i.evidence!.kind,
        date: "",
        gist: "",
        pages: 1,
        addedAt: now,
      }));
    data = { ...data, docs: [...data.docs, ...evidence].slice(-MATTER_LIMITS.docs) };
    const title = matterTitleOf(setup);
    // 로그인하지 않았으면 저장하지 않고 화면에만 둔다 (체험)
    const created = signedIn ? await createMatter(title, data) : null;
    setBusy(null);
    if (created && !created.ok) {
      return setError(matterErrorText(created.error.code, created.error.details?.reason));
    }
    const next: Case = {
      id: created ? created.data.id : null,
      title,
      setup: { tracks: setup.tracks, side: setup.side },
      data: created ? created.data.data : data,
      plan: null,
      unknowns: [],
      steps: {},
      done: [],
      sample: false,
      trial: !created,
    };
    setCurrent(next);
    remember(next);
    intake.clear();
    setNarrative("");
    setTab(setup.side === "plaintiff" ? "timeline" : "issues");
    setPhase("board");
    setSaveState(created ? "saved" : null);
    window.scrollTo({ top: 0 });
  };

  /** 쟁점 정리 (Haiku 고정, 사건 정리판 포함) */
  const runIssues = async () => {
    const c = current;
    if (!c || c.sample || (!c.id && !c.trial)) return;
    setIssuesBusy(true);
    setIssuesError(null);
    // 체험은 저장된 사건이 없어 서버가 이름을 모으지 못한다 — 화면에 있는 개인 이름을 가릴 목록으로 함께 보낸다
    const r = await organizeIssues(c.id, composeIssueText(c.data, 3_000), maskNamesOf(c.data), {
      tier: "light",
      plan: true,
    });
    setIssuesBusy(false);
    if (!r.ok) return setIssuesError(errorText(r.error.code, r.error.details?.reason));
    if (!r.data.ai.used) return setIssuesError(aiSkipText(r.data.ai.reason));
    if (r.data.issues.length === 0) {
      return setIssuesError("쟁점을 찾지 못했어요. 사실관계를 조금 더 적은 뒤 다시 해 주세요.");
    }
    const result = r.data;
    const issues = result.issues
      .map((i) => ({
        id: newId(),
        title: i.title,
        detail: "",
        points: i.points,
        unknowns: [],
        byAi: true,
      }))
      .slice(0, MATTER_LIMITS.issues);
    patch(
      (x) => ({
        ...x,
        plan: result.plan ?? null,
        unknowns: result.unknowns,
        planFor: planKey(issues),
        planStale: false,
        data: { ...x.data, issues },
      }),
      true,
    );
  };

  const back = () => {
    setPhase("setup");
    setCurrent(null);
    setError(null);
    setIssuesError(null);
    setSaveState(null);
    window.scrollTo({ top: 0 });
  };

  const modals = (
    <>
      {modal === "consent" && (
        <Modal title="보내기 전에 확인해 주세요" onClose={() => setModal(null)}>
          <PhotoConsent
            notes={[
              "적은 글과 올린 자료를 AI에게 한 번 보내 읽고 정리해요. 사진·PDF는 그대로, 문서와 적은 글은 연락처·등록번호 같은 개인정보를 가린 뒤 보내요.",
              signedIn
                ? "사진·파일 원본과 적은 글 원문은 저장하지 않아요. 읽어서 정리한 내용만 내 계정의 사건에 저장돼요."
                : "로그인하지 않은 체험이라 아무것도 저장하지 않아요. 정리한 내용은 이 화면에만 있고, 화면을 닫거나 새로 고치면 사라져요.",
              signedIn
                ? "본인 사건 정리라 자료에 적힌 이름은 정리 결과에 남아요. 연락처·등록번호·계좌·주소는 가려요."
                : "체험에서는 당사자로 읽힌 사람 이름을 '인물 A'처럼 바꿔서 보여 줘요(문장 속 이름이 다 걸러지지 않을 수 있어요). 연락처·등록번호·계좌·주소도 가려요.",
            ]}
            sendLabel="사진·PDF·문서와 적은 글을 AI에게 보내 읽는 데 동의합니다 (사진·PDF에는 이름·주소가 가려지지 않은 채 들어 있어요)"
            sensitiveLabel="자료에 든 건강·범죄경력 같은 민감정보 처리에 동의합니다"
            acceptLabel="동의하고 정리하기"
            onAccept={() => void organize()}
            onClose={() => setModal(null)}
          />
        </Modal>
      )}
    </>
  );

  if (phase === "board" && current) {
    return (
      <main className="flex flex-1 flex-col">
        <section className="mx-auto w-full max-w-[1480px] px-3 pt-4 pb-10 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={back} className={BTN_GHOST}>
              ← 처음으로
            </button>
            <span className="text-muted text-[13px]" role="status">
              {current.sample
                ? SAMPLE_NOTICE
                : current.trial
                  ? "체험 중 · 저장되지 않아요"
                  : saveState === "saving"
                    ? "저장하는 중…"
                    : saveState === "failed"
                      ? "저장하지 못했어요. 잠시 뒤 다시 고쳐 주세요."
                      : saveState === "saved"
                        ? "내 계정의 사건에 저장됨"
                        : ""}
            </span>
          </div>
          {current.trial && (
            <div className="rounded-card border-line mt-3 flex flex-wrap items-center justify-between gap-3 border bg-white px-4 py-3">
              <p className="text-ink text-[14px] leading-relaxed">
                로그인하지 않은 체험이에요. 이 화면을 닫거나 새로 고치면 정리한 내용이 사라지고,
                사람 이름은 &lsquo;인물 A&rsquo;처럼 바뀌어 보여요. 로그인하면 내 계정에 저장하고
                이름도 그대로 볼 수 있어요.
              </p>
              {GOOGLE_LOGIN_ENABLED && (
                <button type="button" className={BTN} onClick={() => void signInWithGoogle("/")}>
                  Google로 로그인
                </button>
              )}
            </div>
          )}
          <div className="mt-3">
            <RenewalDesk
              key={current.id ?? (current.trial ? "trial" : "sample")}
              setup={current.setup}
              data={current.data}
              plan={current.plan}
              unknowns={current.unknowns}
              planStale={current.planStale === true}
              sample={current.sample}
              stepState={current.steps}
              marks={current.marks ?? []}
              done={current.done}
              issuesBusy={issuesBusy}
              issuesError={issuesError}
              initialTab={tab}
              onData={(data) => patch((c) => ({ ...c, data }), true)}
              onStepState={(id, s) => patch((c) => ({ ...c, steps: { ...c.steps, [id]: s } }))}
              onDone={(id, on) =>
                patch((c) => ({
                  ...c,
                  done: on ? [...new Set([...c.done, id])] : c.done.filter((x) => x !== id),
                }))
              }
              onOrganizeIssues={() => void runIssues()}
            />
          </div>
        </section>
      </main>
    );
  }

  if (phase === "intake" && isReady(setup)) {
    return (
      <main className="flex flex-1 flex-col">
        <RenewalIntake
          setup={setup}
          intake={intake}
          narrative={narrative}
          onNarrative={setNarrative}
          busy={busy}
          error={error}
          onBack={() => setPhase("setup")}
          onSubmit={submit}
        />
        {modals}
      </main>
    );
  }

  const ready = isReady(setup);
  return (
    <main className="flex flex-1 flex-col">
      <section className="mx-auto w-full max-w-[760px] px-4 pt-10 pb-16 lg:pt-14">
        <h1 className={H1}>두 가지만 고르면 바로 시작해요</h1>
        <p className={LEAD}>고른 내용에 맞춰 사실관계 정리부터 문서 작성까지 차례로 안내해요.</p>

        <fieldset className={`${CARD} mt-7`}>
          <legend className="text-ink float-left mb-3 w-full text-[18px] font-black">
            1. 어떤 일인가요?{" "}
            <span className="text-muted text-[14px] font-semibold">둘 다 골라도 돼요</span>
          </legend>
          <div className="clear-both grid gap-3 sm:grid-cols-2">
            {TRACKS.map((t) => {
              const on = setup.tracks.includes(t);
              return (
                <label key={t} className={check(on)}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() => setSetup((s) => ({ ...s, tracks: toggleTrack(s.tracks, t) }))}
                  />
                  <span aria-hidden="true" className={box(on, false)}>
                    ✓
                  </span>
                  <span>
                    <span className="text-ink block text-[18px] font-black">{TRACK_LABEL[t]}</span>
                    <span className="text-muted block text-[14px] leading-relaxed">
                      {TRACK_HINT[t]}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <fieldset className={`${CARD} mt-4`}>
          <legend className="text-ink float-left mb-3 w-full text-[18px] font-black">
            2. 어느 쪽인가요?{" "}
            <span className="text-muted text-[14px] font-semibold">한쪽만 골라요</span>
          </legend>
          <div className="clear-both grid gap-3 sm:grid-cols-2">
            {SIDES.map((s) => {
              const on = setup.side === s;
              return (
                <label key={s} className={check(on)}>
                  <input
                    type="radio"
                    name="rn-side"
                    className="sr-only"
                    checked={on}
                    onChange={() => setSetup((x) => ({ ...x, side: s }))}
                  />
                  <span aria-hidden="true" className={box(on, true)}>
                    ✓
                  </span>
                  <span>
                    <span className="text-ink block text-[18px] font-black">
                      {sideName(s, setup.tracks.length > 0 ? setup.tracks : ["civil"])}
                      <span className="text-muted ml-1.5 text-[14px] font-semibold">
                        {s === "plaintiff" ? "작성하기" : "받은 문서 올리기"}
                      </span>
                    </span>
                    <span className="text-muted block text-[14px] leading-relaxed">
                      {SIDE_HINT[s]}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button type="button" className={BTN_MAIN} disabled={!ready || !!busy} onClick={start}>
            {ready
              ? `${trackName(setup.tracks)} · ${sideName(setup.side, setup.tracks)}로 시작하기`
              : "위 두 가지를 골라 주세요"}
          </button>
          <a href="#renewal-examples" className={BTN}>
            예시로 둘러보기
          </a>
        </div>
        <p className="text-muted mt-3 text-[13px] leading-relaxed">
          {signedIn
            ? "정리한 내용은 내 계정의 사건으로 저장돼요."
            : "로그인 없이도 해 볼 수 있어요(체험). 체험은 저장되지 않고 하루에 해 볼 수 있는 횟수가 적어요. 로그인하면 내 계정에 저장돼요."}{" "}
          문서 작성·내보내기는 이 기기 안에서만 이뤄져요.
        </p>
        {error && (
          <p role="alert" className="text-warn-text mt-3 text-[14px]">
            {error}
          </p>
        )}

        {signedIn && recent.length > 0 && (
          <div className="mt-8">
            <h2 className="text-ink text-[16px] font-black">이어서 하기</h2>
            <ul className="mt-2 space-y-2">
              {recent.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => void openRecent(c)}
                    className="rounded-card border-line hover:border-ink flex w-full items-center justify-between gap-3 border bg-white px-4 py-3 text-left"
                  >
                    <span className="text-ink text-[15px] font-bold">
                      {trackName(c.tracks)} · {sideName(c.side, c.tracks)}
                    </span>
                    <span className="text-muted text-[13px]">{c.at.slice(0, 10)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div id="renewal-examples" className="mt-10 scroll-mt-20">
          <h2 className="text-ink text-[18px] font-black">예시 사건 둘러보기</h2>
          <p className="text-muted mt-1 text-[14px] leading-relaxed">
            {SAMPLE_NOTICE}. 사람·업체 이름과 서류 글은 모두 지어낸 것이에요. 로그인 없이 바로
            열리고 AI를 부르지 않아요. 고쳐도 저장되지 않아요.
          </p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {RENEWAL_EXAMPLES.map((ex) => (
              <li key={ex.id} className={ex.featured ? "sm:col-span-1" : ""}>
                <button
                  type="button"
                  onClick={() => openExample(ex)}
                  className={`rounded-card hover:border-ink flex h-full w-full flex-col gap-1 border bg-white px-4 text-left ${
                    ex.featured ? "border-ink py-5" : "border-line py-3"
                  }`}
                >
                  {ex.featured && (
                    <span className="bg-cream text-ink w-fit rounded-full px-2.5 py-0.5 text-[12px] font-bold">
                      대표 예시
                    </span>
                  )}
                  <span
                    className={`text-ink font-black ${ex.featured ? "text-[19px]" : "text-[16px]"}`}
                  >
                    {ex.label}
                  </span>
                  <span className="text-muted text-[14px] leading-relaxed">{ex.blurb}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>
      {modals}
    </main>
  );
}
