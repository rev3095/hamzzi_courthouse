// 앱의 전문 에이전트 화면 (F-018, DEC-057): 내집마련·고소미·중고천국. 웹 /assistants·/assistants/[id]를 휴대폰 한 줄 배치로 옮겼다.
// - 대화: 한 번 보내기 = 질문 1건. 둘째 질문부터 이어 묻기. 개인정보 확인·민감정보 동의는 Sheet로 받는다(ReadScreen과 같은 흐름).
//   하루 횟수·비용 상한·인용 검증·개인정보 가림은 서버가 일반 질문과 같게 맡는다. 답은 검증된 문단(AnswerView)만 보인다.
// - 아카이브: 가상 사연으로 미리 만든 질답 세트(앱 안에 묶은 저장소 JSON). 서버를 부르지 않아 오프라인에서도 보인다.
// - 오프라인·서버에 닿지 않으면(ctx.net !== "live") 대화는 막고 아카이브만 보인다.
// 승패·유불리·승률 표시는 만들지 않는다(절대 규칙 2). AI가 쓴 내용이 보이는 자리에는 AI_NOTICE를 둔다(절대 규칙 6).
// 대화는 화면 메모리에만 두고 기기 저장소에 남기지 않는다.
import { useEffect, useRef, useState } from "react";
import { AI_NOTICE } from "@/lib/api/respond";
import {
  ASSISTANTS,
  ASSISTANT_LIST,
  SERVICE_NAMES_NOTICE,
  inScope,
  isAssistantId,
  type AssistantId,
} from "@/lib/assistants/agents";
import type { ArchiveItem } from "@/lib/assistants/archive";
import { DOC_STAGE_LABEL, SIDE_LABEL, type ArchiveSide } from "@/lib/assistants/archive-scenarios";
import type { DemoAnalysisResult } from "@/lib/citations/policy";
import { MAX_INPUT_CHARS } from "@/lib/inquiries/policy";
import { confirmPii, errorText, sendFeedback, type ApiError } from "./api";
import { analyzeWithAssistant, createAssistantInquiry, loadArchive } from "./api-assistants";
import type { Ctx } from "./nav";
import { Icon } from "./ornament";
import { AnswerView, Eyebrow, Feedback, Notice, Sheet, sourceLabel } from "./ui";
import "./assistants.css";

// ── 아이콘 (웹 components/assistants/AssistantIcon과 같은 선 아이콘) ────────
const PATHS: Record<AssistantId, string[]> = {
  home: ["M4 11.5 12 5l8 6.5", "M6.5 10v8.5h11V10", "M10 18.5v-4.5h4v4.5"],
  report: ["M12 4 5 6.5v5c0 4.2 3 7.4 7 8.5 4-1.1 7-4.3 7-8.5v-5L12 4Z", "m9 12 2.2 2.2L15.5 10"],
  market: ["M4 8.5 12 5l8 3.5v8L12 20l-8-3.5v-8Z", "M4 8.5 12 12l8-3.5", "M12 12v8"],
};

function Emblem({ id, size = 44 }: { id: AssistantId; size?: number }) {
  return (
    <span className="as-emblem" style={{ width: size, height: size }} aria-hidden="true">
      <svg
        width={Math.round(size * 0.52)}
        height={Math.round(size * 0.52)}
        viewBox="0 0 24 24"
        fill="none"
      >
        {PATHS[id].map((d) => (
          <path
            key={d}
            d={d}
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>
    </span>
  );
}

// ── 목록 ────────────────────────────────────────────────────
export function AssistantsScreen({ ctx }: { ctx: Ctx }) {
  return (
    <div className="as-wrap">
      <section className="as-intro">
        <Eyebrow>전문 에이전트</Eyebrow>
        <h1>분야를 아는 에이전트에게 물어보세요</h1>
        <p className="muted">
          일반 질문과 같은 방식으로 법제처에서 법령·판례를 먼저 찾아 근거와 함께 답해요. 분야마다
          먼저 보는 조문과 사례 판례가 달라요.
        </p>
      </section>
      <ul className="as-list">
        {ASSISTANT_LIST.map((a) => (
          <li key={a.id} data-as={a.id}>
            <button className="as-card" onClick={() => ctx.go({ name: "assistant", id: a.id })}>
              <Emblem id={a.id} />
              <span className="as-card-body">
                <b>{a.name}</b>
                <span>{a.tagline}</span>
                <span className="as-sub">{a.subtitle}</span>
              </span>
              <span className="as-go" aria-hidden="true">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">{SERVICE_NAMES_NOTICE}</p>
      {ctx.net !== "live" && (
        <p className="muted small">
          지금은 서버에 닿지 않아 대화는 쉬어요. 미리 만든 질답은 볼 수 있어요.
        </p>
      )}
      <Notice>{AI_NOTICE} · 판단은 법원·수사기관이 해요</Notice>
    </div>
  );
}

// ── 에이전트 화면 ───────────────────────────────────────────
type Turn = {
  id: string;
  question: string;
  status: "analyzing" | "done" | "error";
  result?: DemoAnalysisResult;
  resultId?: string;
  error?: ApiError;
};

type Pending =
  { kind: "consent"; text: string } | { kind: "pii"; id: string; masked: string; count: number };

type TabKey = "chat" | "archive";

export function AssistantScreen({ ctx, id, onBack }: { ctx: Ctx; id: string; onBack: () => void }) {
  if (!isAssistantId(id)) {
    return (
      <div className="as-wrap">
        <button className="backlink" onClick={onBack}>
          <Icon name="back" size={16} /> 돌아가기
        </button>
        <section className="card">
          <p>찾는 에이전트가 없어요.</p>
        </section>
      </div>
    );
  }
  return <AssistantBody key={id} ctx={ctx} id={id} onBack={onBack} />;
}

function AssistantBody({ ctx, id, onBack }: { ctx: Ctx; id: AssistantId; onBack: () => void }) {
  const a = ASSISTANTS[id];
  const live = ctx.net === "live";
  const [tab, setTab] = useState<TabKey>(live ? "chat" : "archive");
  const shown: TabKey = live ? tab : "archive";
  const [draft, setDraft] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const alive = useRef(true);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (turns.length > 0) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);

  const busy = sending || turns.some((t) => t.status === "analyzing");
  const lastDone = [...turns].reverse().find((t) => t.status === "done");

  const update = (turnId: string, patch: Partial<Turn>) =>
    setTurns((ts) => ts.map((t) => (t.id === turnId ? { ...t, ...patch } : t)));

  /** 분석은 한 번만 부른다 (재시도 없음 — 이중 과금 방지) */
  const runAnalysis = async (inquiryId: string, masked: string) => {
    setDraft("");
    setTurns((ts) => [...ts, { id: inquiryId, question: masked, status: "analyzing" }]);
    const r = await analyzeWithAssistant(inquiryId, id);
    if (!alive.current) return;
    if (r.ok)
      update(inquiryId, { status: "done", result: r.data.result, resultId: r.data.resultId });
    else update(inquiryId, { status: "error", error: r.error });
  };

  const send = async (text: string, consent = false) => {
    if (!live || busy || !text.trim()) return;
    setSending(true);
    setPending(null);
    const created = await createAssistantInquiry(text, {
      sensitiveConsent: consent,
      parentInquiryId: lastDone?.id ?? null,
    });
    if (!alive.current) return;
    setSending(false);
    if (!created.ok) {
      if (created.error.code === "CONSENT_REQUIRED") return setPending({ kind: "consent", text });
      setTurns((ts) => [
        ...ts,
        { id: `e${Date.now()}`, question: "", status: "error", error: created.error },
      ]);
      return;
    }
    if (created.data.piiConfirmationRequired) {
      return setPending({
        kind: "pii",
        id: created.data.id,
        masked: created.data.maskedText,
        count: created.data.piiFindings.length,
      });
    }
    await runAnalysis(created.data.id, created.data.maskedText);
  };

  const acceptPii = async (p: Extract<Pending, { kind: "pii" }>) => {
    setPending(null);
    setSending(true);
    const ok = await confirmPii(p.id);
    if (!alive.current) return;
    setSending(false);
    if (!ok.ok) {
      setTurns((ts) => [...ts, { id: p.id, question: p.masked, status: "error", error: ok.error }]);
      return;
    }
    await runAnalysis(p.id, p.masked);
  };

  /** 아카이브 질문으로 체험하기: 같은 질문을 보내면 서버가 저장된 답을 재생한다(질문 횟수에 들어가지 않는다) */
  const tryArchive = (question: string) => {
    setTab("chat");
    void send(question);
  };

  return (
    <div className="as-wrap" data-as={id}>
      <button className="backlink" onClick={onBack}>
        <Icon name="back" size={16} /> 에이전트 목록
      </button>

      <section className="as-head">
        <Emblem id={id} size={52} />
        <div>
          <Eyebrow>전문 에이전트</Eyebrow>
          <h1>{a.name}</h1>
          <p>{a.subtitle}</p>
        </div>
      </section>
      {a.disclaimer && <p className="muted small">{a.disclaimer}</p>}
      {!a.disclaimer && id !== "home" && <p className="muted small">{SERVICE_NAMES_NOTICE}</p>}

      <div className="as-tabs" role="tablist" aria-label="에이전트 화면">
        <button
          role="tab"
          aria-selected={shown === "chat"}
          className={shown === "chat" ? "on" : ""}
          disabled={!live}
          onClick={() => setTab("chat")}
        >
          대화하기
        </button>
        <button
          role="tab"
          aria-selected={shown === "archive"}
          className={shown === "archive" ? "on" : ""}
          onClick={() => setTab("archive")}
        >
          미리 만든 질답
        </button>
      </div>

      {!live && (
        <p className="as-offline" role="status">
          {ctx.net === "checking"
            ? "서버 연결을 확인하고 있어요. 그동안 미리 만든 질답을 볼 수 있어요."
            : "지금은 서버에 닿지 않아 대화는 쉬어요. 미리 만든 질답은 기기 안 자료로 볼 수 있어요."}
        </p>
      )}

      {shown === "chat" && (
        <section className="as-chat" aria-label={`${a.name}와 대화`}>
          <div className="as-log" role="log" aria-live="polite" aria-busy={busy}>
            <div className="as-bot-row">
              <Emblem id={id} size={32} />
              <div className="as-bubble">
                <p>{a.greeting}</p>
              </div>
            </div>
            {turns.map((t) => (
              <TurnView key={t.id} ctx={ctx} assistant={id} turn={t} />
            ))}
            {sending && (
              <div className="as-bot-row">
                <Emblem id={id} size={32} />
                <div className="as-bubble" role="status">
                  <Dots /> 개인정보를 가리는 중
                </div>
              </div>
            )}
            <div ref={end} />
          </div>

          <form
            className="as-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <label className="sr" htmlFor={`as-input-${id}`}>
              {a.name}에게 질문하기
            </label>
            <textarea
              id={`as-input-${id}`}
              rows={4}
              value={draft}
              maxLength={MAX_INPUT_CHARS}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                lastDone
                  ? "이어서 묻고 싶은 것을 적어 주세요"
                  : "있었던 일을 적어 주세요 (이름·연락처·계좌번호는 빼고)"
              }
            />
            <div className="row end">
              {turns.length > 0 && !busy && (
                <button type="button" className="textbtn" onClick={() => setTurns([])}>
                  새 대화
                </button>
              )}
              <button type="submit" className="as-send" disabled={busy || !draft.trim()}>
                {lastDone ? "이어서 묻기" : "보내기"}
              </button>
            </div>
            <p className="muted small">
              답변 모드 Pro Max 고정 · 분석이 끝난 질문마다 하루 횟수에 들어가요(미리 만든 질답은
              빼고).
            </p>
          </form>

          {turns.length === 0 && (
            <div className="as-starters" role="group" aria-label="질문 예">
              <p className="eyebrow">이렇게 물어볼 수 있어요</p>
              {a.starters.map((s) => (
                <button key={s} type="button" className="as-chip" onClick={() => setDraft(s)}>
                  {s.trim()}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {shown === "archive" && (
        <ArchiveList ctx={ctx} assistant={id} onTry={live ? tryArchive : null} />
      )}

      {pending?.kind === "consent" && (
        <Sheet title="민감한 내용이 보여요" onClose={() => setPending(null)}>
          <p>
            건강·범죄경력처럼 민감한 내용으로 보이는 부분이 있어요. 동의하시면 그 내용이 들어간 가린
            문장으로 법령·판례를 찾고 답변을 만들어요.
          </p>
          <div className="row end">
            <button className="ghost" onClick={() => setPending(null)}>
              보내지 않기
            </button>
            <button className="primary" onClick={() => void send(pending.text, true)}>
              동의하고 답변 받기
            </button>
          </div>
        </Sheet>
      )}
      {pending?.kind === "pii" && (
        <Sheet title="개인정보를 가렸어요" onClose={() => setPending(null)}>
          <p>개인정보로 보이는 {pending.count}곳을 가렸어요. 아래 문장으로 분석할까요?</p>
          <p className="quote-in">{pending.masked}</p>
          <div className="row end">
            <button className="ghost" onClick={() => setPending(null)}>
              그만두기
            </button>
            <button className="primary" onClick={() => void acceptPii(pending)}>
              가린 문장으로 분석하기
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}

function Dots() {
  return (
    <span className="as-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function TurnView({ ctx, assistant, turn }: { ctx: Ctx; assistant: AssistantId; turn: Turn }) {
  return (
    <div className="as-turn">
      {turn.question && <p className="as-me">{turn.question}</p>}
      <div className="as-bot-row">
        <Emblem id={assistant} size={32} />
        {turn.status === "analyzing" && (
          <div className="as-bubble" role="status">
            <Dots /> 법령·판례를 찾고 답변을 정리하는 중이에요
          </div>
        )}
        {turn.status === "error" && turn.error && (
          <div className="as-bubble">
            <p role="alert" className="warn">
              {errorText(turn.error)}
            </p>
            {turn.error.code === "LOGIN_REQUIRED" && !ctx.signedIn && (
              <button className="textbtn" onClick={ctx.login}>
                Google로 로그인하기
              </button>
            )}
          </div>
        )}
        {turn.status === "done" && turn.result && (
          <>
            <Answer ctx={ctx} assistant={assistant} result={turn.result} />
            {turn.resultId && <Feedback resultId={turn.resultId} send={sendFeedback} />}
          </>
        )}
      </div>
    </div>
  );
}

function Answer({
  ctx,
  assistant,
  result,
}: {
  ctx: Ctx;
  assistant: AssistantId;
  result: DemoAnalysisResult;
}) {
  const outside = !inScope(assistant, result.section);
  return (
    <div className="as-bubble as-answer">
      {result.mode === "replay" && (
        <p className="muted small">미리 만들어 둔 답변이에요. 질문 횟수에 들어가지 않아요.</p>
      )}
      {result.assistantTalk && (
        <div className="as-talk">
          {/* 대화 한마디는 근거가 없는 말이라 아래 근거 답변과 구분한다 */}
          <p className="as-talk-label">대화 정리 · 근거 아님</p>
          <p>{result.assistantTalk.reply}</p>
          {result.assistantTalk.asks.length > 0 && (
            <>
              <p className="as-talk-label">이런 점을 알려 주시면 더 맞는 근거를 찾아볼게요</p>
              <ul>
                {result.assistantTalk.asks.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {outside && (
        <p className="muted small">
          이 질문은 {ASSISTANTS[assistant].name}이 주로 다루는 분야 밖으로 보여요. 법정 탭의 일반
          질문으로 물어보면 그 분야에 맞춰 정리해요.{" "}
          <button className="textbtn" onClick={() => ctx.go({ name: "home" })}>
            일반 질문하기
          </button>
        </p>
      )}
      <Notice>
        {result.aiNotice}
        {result.mode === "search_only" ? " · AI 답변 없이 검색 결과만" : ""}
      </Notice>
      <AnswerView result={result} online={ctx.online} />
    </div>
  );
}

// ── 아카이브 ────────────────────────────────────────────────
type Filter = "all" | ArchiveSide;
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "plaintiff", label: "원고 쪽" },
  { key: "defendant", label: "피고 쪽" },
];

function ArchiveList({
  ctx,
  assistant,
  onTry,
}: {
  ctx: Ctx;
  assistant: AssistantId;
  onTry: ((q: string) => void) | null;
}) {
  const [items, setItems] = useState<ArchiveItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    let on = true;
    loadArchive(assistant).then(
      (list) => on && setItems(list),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [assistant]);

  const shown = (items ?? []).filter((i) => filter === "all" || i.side === filter);

  return (
    <section className="as-archive" aria-label="미리 만든 질답">
      <p className="muted">
        가상 사연으로 미리 만든 질문과 답변이에요. 기기 안 자료라 서버에 닿지 않아도 볼 수 있어요.
      </p>
      <Notice>{AI_NOTICE} · 가상 사연으로 미리 만든 답변</Notice>
      <div className="chips" role="radiogroup" aria-label="입장 고르기">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="radio"
            aria-checked={filter === f.key}
            className={filter === f.key ? "on" : ""}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {items === null && !failed && <p className="muted">불러오는 중이에요…</p>}
      {failed && <p className="muted">미리 만든 질답을 열지 못했어요.</p>}
      {items !== null && shown.length === 0 && <p className="muted">준비된 세트가 없어요.</p>}
      <ul className="as-arch-list">
        {shown.map((item) => (
          <ArchiveCard key={item.id} ctx={ctx} item={item} onTry={onTry} />
        ))}
      </ul>
    </section>
  );
}

function ArchiveCard({
  ctx,
  item,
  onTry,
}: {
  ctx: Ctx;
  item: ArchiveItem;
  onTry: ((q: string) => void) | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="as-arch">
      <div className="as-badges">
        <span className="as-badge strong">{SIDE_LABEL[item.side]}</span>
        <span className="as-badge">{DOC_STAGE_LABEL[item.stage]}</span>
        <span className="as-badge">가상 사연</span>
      </div>
      <h3>{item.title}</h3>
      <p className={`as-q ${open ? "" : "clamp"}`}>“{item.question}”</p>
      <div className="row gap">
        <button className="as-chip strong" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "답변 보기"}
        </button>
        {onTry && (
          <button className="textbtn" onClick={() => onTry(item.question)}>
            이 질문으로 대화하기
          </button>
        )}
      </div>

      {open && (
        <div className="as-arch-body">
          {item.situation && (
            <Block title="지금 상황">
              <p>{item.situation}</p>
            </Block>
          )}
          {(item.steps.now || item.steps.next.length > 0) && (
            <Block title="절차상 지금 단계">
              {item.steps.now && (
                <p className="as-now">
                  <b>지금 · </b>
                  {item.steps.now}
                </p>
              )}
              {item.steps.next.length > 0 && (
                <ol className="as-steps">
                  {item.steps.next.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              )}
            </Block>
          )}
          <SidePoints title="민사 관점" side={item.civil} />
          <SidePoints title="형사 관점" side={item.criminal} />
          {item.evidence.length > 0 && (
            <Block title="필요한 증거">
              <ul className="as-evidence">
                {item.evidence.map((e) => (
                  <li key={e.item}>
                    <span className="as-badge">{e.status}</span>
                    <span>
                      <b>{e.item}</b>
                      <span className="muted"> — {e.why}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Block>
          )}
          {item.document.steps.length > 0 && (
            <Block title={item.document.title || "서류 정리 순서"}>
              <ol className="as-steps">
                {item.document.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </Block>
          )}
          <Block title="근거 답변">
            <Notice>{item.result.aiNotice} · 만든 시점의 법령·판례 기준</Notice>
            <AnswerView result={item.result} online={ctx.online} />
          </Block>
          <p className="muted small">
            가상 사연으로 미리 만든 답변이에요. 내 사건도 같은 결과가 나온다는 뜻이 아니에요. 판단은
            법원·수사기관이 해요.
          </p>
        </div>
      )}
    </li>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="as-block">
      <h4>{title}</h4>
      {children}
    </div>
  );
}

function SidePoints({ title, side }: { title: string; side: ArchiveItem["civil"] }) {
  // 민사·형사 관점 문단은 검증을 통과한 것만 저장돼 있다. 법제처 근거 없이 쓴 문단(DEC-055)은 출처 없이 문단만 보인다
  return (
    <Block title={title}>
      {side.points.length > 0 ? (
        <ol className="as-points">
          {side.points.map((p, i) => (
            <li key={i}>
              <p>{p.text}</p>
              {p.check === "verified" && (
                <p className="as-src">근거 확인 · {sourceLabel(p.source)}</p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted small">
          {side.note ?? "이번 자료에서는 이 관점의 근거를 찾지 못했어요."}
        </p>
      )}
    </Block>
  );
}
