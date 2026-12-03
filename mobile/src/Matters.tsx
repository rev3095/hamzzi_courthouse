// 앱의 사건 진행 (F-016, DEC-053) — 웹 /matters(components/matters)를 휴대폰 한 줄 배치로 다시 짠 화면.
// - 정리 도구다: 서류에 적힌 사실·당사자·요구·조항과 사용자의 메모, 출처가 붙은 조사 내용을 모을 뿐
//   승패·유불리·책임 판정 항목을 두지 않는다(절대 규칙 2). 머리의 숫자는 담긴 항목 수일 뿐이다.
// - 이름은 본인 사건 정리를 위해 이 화면에서만 그대로 보인다(절대 규칙 4의 사건 진행 예외). 연락처 꼴은 서버가 가린다.
// - 로그인 전·서버에 닿지 않을 때는 가상 사건 프리셋(DEC-061)만 저장 없이 보여 준다. 고친 내용은 화면 메모리에만 있다.
// - AI가 읽거나 쓴 내용에는 AI_NOTICE를 붙인다. 쟁점 근거는 서버가 인용 검증을 통과시킨 문단만 온다.
import "./matters.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AI_NOTICE } from "@/lib/api/respond";
import { CASEFILE_LIMITS } from "@/lib/casefile/limits";
import { prepareAttachment, type PreparedImage } from "@/lib/client/casefile";
import {
  MATTER_KINDS,
  MATTER_KIND_LABEL,
  MATTER_LIMITS,
  MATTER_SIDES,
  MATTER_SIDE_LABEL,
  NOTE_KIND_LABEL,
  composeIssueText,
  mergeReading,
  newId,
  sortFacts,
  type MatterData,
  type MatterKind,
  type MatterNote,
  type MatterParty,
  type MatterSide,
  type MatterSummary,
  type MySide,
} from "@/lib/matters/model";
import type { COMPANY_LIMITS as WEB_COMPANY_LIMITS, CompanyReport } from "@/lib/matters/policy";
import { MATTER_PRESETS, PRESET_NOTICE } from "@/lib/matters/presets";
import type { ApiError } from "./api";
import {
  aiSkipText,
  createMatter,
  deleteMatter,
  getMatter,
  listMatters,
  matterError,
  organizeIssues,
  readMatterDocs,
  researchCompany,
  saveMatter,
  summarizeText,
  type CompanyResult,
  type LoadedMatter,
} from "./api-matters";
import type { Ctx } from "./nav";
import { Notice, Out, Sheet } from "./ui";

/** lib/matters/policy COMPANY_LIMITS와 같은 값 (서버 규칙 모듈을 앱 묶음에 끌어오지 않으려고 옮겨 둔다 — 타입이 같은지 본다) */
const COMPANY_LIMITS = {
  nameChars: 60,
  urls: 4,
  pastedChars: 6_000,
} as const satisfies typeof WEB_COMPANY_LIMITS;

type Update = (fn: (d: MatterData) => MatterData) => void;
type TabKey = "overview" | "parties" | "facts" | "issues" | "docs" | "company" | "summary";
const TABS: { key: TabKey; name: string }[] = [
  { key: "overview", name: "개요" },
  { key: "docs", name: "자료" },
  { key: "facts", name: "사실 흐름" },
  { key: "parties", name: "당사자" },
  { key: "issues", name: "쟁점" },
  { key: "company", name: "기업 조사" },
  { key: "summary", name: "요약·노트" },
];

/** AI 기능을 쓸 수 없는 이유. null이면 쓸 수 있다 */
type AiLock = null | "offline" | "login" | "preset";

const MY_SIDE: Record<MySide, string> = {
  claimant: "요구·청구하는 쪽",
  respondent: "요구·청구를 받은 쪽",
  unknown: "정하지 않음",
};

const personNamesOf = (d: MatterData) =>
  d.parties.filter((p) => p.kind === "person").map((p) => p.name);
const docTitle = (d: MatterData, docId: string | null) =>
  d.docs.find((x) => x.id === docId)?.title ?? "";

function companyNoteBody(r: CompanyReport): string {
  const block = (title: string, lines: string[]) =>
    lines.length > 0 ? [`■ ${title}`, ...lines.map((l) => `- ${l}`)] : [];
  return [
    ...(r.overview ? ["■ 무엇을 하는 회사인가", r.overview] : []),
    ...block("주력 제품·서비스", r.products),
    ...(r.business ? ["■ 매출·판매 방식", r.business] : []),
    ...block("핵심 기술·아이템", r.items),
    ...block("기본 정보", r.basics),
    ...block("자료에서 확인하지 못한 것", r.unknowns),
  ].join("\n");
}

// ── 공통 조각 ────────────────────────────────────────────────

function AiTag() {
  return <span className="mt-aitag">{AI_NOTICE}</span>;
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="mt-empty">{children}</p>;
}

function Title({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mt-title">
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
    </div>
  );
}

/** 오류 한 줄. 로그인이 필요하면 로그인 버튼을 함께 둔다 */
function Fail({ error, onLogin }: { error: ApiError | string | null; onLogin: () => void }) {
  if (!error) return null;
  const text = typeof error === "string" ? error : matterError(error);
  const login = typeof error !== "string" && error.code === "UNAUTHENTICATED";
  return (
    <div role="alert" className="mt-alert">
      <p>{text}</p>
      {login && (
        <button className="ghost" onClick={onLogin}>
          Google로 로그인
        </button>
      )}
    </div>
  );
}

/** AI 기능이 잠긴 이유를 알리는 상자 */
function Locked({ lock, onLogin }: { lock: Exclude<AiLock, null>; onLogin: () => void }) {
  if (lock === "offline")
    return <p className="mt-lock">서버에 닿지 않아요. 인터넷 연결 뒤 쓸 수 있어요.</p>;
  if (lock === "preset")
    return (
      <p className="mt-lock">
        가상 사건에서는 AI 기능을 쓰지 않아요. 개요에서 내 사건으로 가져온 뒤 쓸 수 있어요.
      </p>
    );
  return (
    <div className="mt-lock">
      <p>AI 기능은 로그인한 뒤 내 사건에서 쓸 수 있어요.</p>
      <button className="ghost" onClick={onLogin}>
        Google로 로그인
      </button>
    </div>
  );
}

/** 지우기 확인 (브라우저 확인창 대신 아래에서 올라오는 창) */
function useConfirm(): [(text: string, run: () => void) => void, ReactNode] {
  const [ask, setAsk] = useState<{ text: string; run: () => void } | null>(null);
  const close = useCallback(() => setAsk(null), []);
  const sheet = ask && (
    <Sheet title="지울까요?" onClose={close}>
      <p className="mt-sheet-text">{ask.text}</p>
      <div className="mt-row end">
        <button className="ghost" onClick={close}>
          그만두기
        </button>
        <button
          className="primary danger"
          onClick={() => {
            ask.run();
            setAsk(null);
          }}
        >
          지우기
        </button>
      </div>
    </Sheet>
  );
  return [(text, run) => setAsk({ text, run }), sheet];
}

function Counts({ d }: { d: { docs: number; parties: number; issues: number; notes: number } }) {
  return (
    <span className="mt-counts">
      자료 {d.docs} · 당사자 {d.parties} · 쟁점 {d.issues} · 노트 {d.notes}
    </span>
  );
}

const countsOf = (d: MatterData) => ({
  docs: d.docs.length,
  parties: d.parties.length,
  issues: d.issues.length,
  notes: d.notes.length,
});

// ── 화면 ────────────────────────────────────────────────────

export function MattersScreen({
  ctx,
  signedIn,
  onLogin,
}: {
  ctx: Ctx;
  signedIn: boolean;
  onLogin: () => void;
}) {
  const live = ctx.net === "live";
  const mine = live && signedIn;
  // 고친 가상 사건은 프리셋별로 이 화면 메모리에만 둔다
  const [presetId, setPresetId] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, MatterData>>({});
  const [imported, setImported] = useState<LoadedMatter | null>(null);
  const preset = MATTER_PRESETS.find((p) => p.id === presetId);

  if (preset) {
    const data = edits[preset.id] ?? preset.data;
    const update: Update = (fn) =>
      setEdits((e) => ({ ...e, [preset.id]: fn(e[preset.id] ?? preset.data) }));
    return (
      <div className="mt-root">
        <Board
          id={preset.id}
          title={preset.title}
          data={data}
          update={update}
          ctx={ctx}
          lock={!live ? "offline" : !signedIn ? "login" : "preset"}
          onLogin={onLogin}
          onBack={() => setPresetId(null)}
          banner={
            <div className="mt-banner">
              <p>{PRESET_NOTICE}</p>
              <Notice>{AI_NOTICE}</Notice>
            </div>
          }
          onImport={
            mine
              ? async () => {
                  const r = await createMatter(preset.title, data);
                  if (!r.ok) return r.error;
                  setPresetId(null);
                  setImported(r.data);
                  return null;
                }
              : undefined
          }
        />
      </div>
    );
  }

  const presets = (
    <section className="mt-section" aria-label="가상 사건">
      <Title
        title="가상 사건으로 둘러보기"
        hint={
          mine
            ? "지어낸 사건으로 기능을 먼저 살펴보고, 마음에 들면 내 사건으로 가져올 수 있어요."
            : "사람 이름 없이 지어낸 사건이에요. 저장하지 않고 둘러볼 수 있어요."
        }
      />
      <ul className="mt-list">
        {MATTER_PRESETS.map((p) => (
          <li key={p.id}>
            <button className="mt-item" onClick={() => setPresetId(p.id)}>
              <b>{p.title}</b>
              <Counts d={countsOf(p.data)} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div className="mt-root">
      {mine ? (
        <Workspace
          ctx={ctx}
          onLogin={onLogin}
          presets={presets}
          imported={imported}
          clearImported={() => setImported(null)}
        />
      ) : (
        <>
          <header className="mt-head">
            <p className="mt-eyebrow">사건 진행</p>
            <h1>내 사건 정리</h1>
            <p>
              서류를 읽어 사실 흐름·당사자·쟁점을 한곳에 모아 정리해요. 어느 쪽이 옳은지는 정하지
              않아요.
            </p>
            {live ? (
              <button className="primary" onClick={onLogin}>
                Google로 로그인하면 내 사건을 저장해요
              </button>
            ) : (
              <p className="mt-lock">
                지금은 서버에 닿지 않아 가상 사건만 보여 드려요. 내 사건 저장과 AI 기능은 인터넷
                연결 뒤 쓸 수 있어요.
              </p>
            )}
          </header>
          {presets}
        </>
      )}
    </div>
  );
}

// ── 내 사건 (로그인 + 서버 연결) ─────────────────────────────

type SaveState = "idle" | "saving" | "saved" | "failed";

function Workspace({
  ctx,
  onLogin,
  presets,
  imported,
  clearImported,
}: {
  ctx: Ctx;
  onLogin: () => void;
  presets: ReactNode;
  imported: LoadedMatter | null;
  clearImported: () => void;
}) {
  const [list, setList] = useState<MatterSummary[] | null>(null);
  const [matter, setMatter] = useState<LoadedMatter | null>(null);
  const [firstTab, setFirstTab] = useState<TabKey>("overview");
  const [title, setTitle] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<{ id: string; data: MatterData } | null>(null);
  const [confirm, confirmSheet] = useConfirm();

  const refresh = useCallback(async () => {
    const r = await listMatters();
    if (r.ok) setList(r.data.items);
    else setError(r.error);
  }, []);
  useEffect(() => {
    // 처음 한 번 내 사건 목록을 불러온다
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // 가상 사건을 내 사건으로 가져오면 그 사건을 바로 연다
  useEffect(() => {
    if (!imported) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMatter(imported);
    setFirstTab("overview");
    setSave("idle");
    clearImported();
    void refresh();
  }, [imported, clearImported, refresh]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const job = pending.current;
    if (!job) return;
    pending.current = null;
    setSave("saving");
    const r = await saveMatter(job.id, { data: job.data });
    if (r.ok) setSave("saved");
    else {
      setSave("failed");
      setError(r.error);
    }
  }, []);

  // 고칠 때마다 잠깐 기다렸다가 저장한다. 화면을 떠날 때 남은 변경은 바로 보낸다
  const update = useCallback<Update>(
    (fn) => {
      setMatter((m) => {
        if (!m) return m;
        const data = fn(m.data);
        pending.current = { id: m.id, data };
        return { ...m, data };
      });
      setSave("saving");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), 900);
    },
    [flush],
  );
  useEffect(() => () => void flush(), [flush]);

  async function open(id: string) {
    setError(null);
    setBusy(true);
    const r = await getMatter(id);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setMatter(r.data);
    setFirstTab("overview");
    setSave("idle");
  }

  async function create() {
    setError(null);
    setBusy(true);
    const r = await createMatter(title.trim());
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setTitle("");
    setMatter(r.data);
    // 새 사건은 서류 올리기부터 시작한다
    setFirstTab("docs");
    setSave("idle");
    void refresh();
  }

  async function back() {
    await flush();
    setMatter(null);
    setError(null);
    void refresh();
  }

  if (matter) {
    return (
      <Board
        key={matter.id}
        id={matter.id}
        title={matter.title}
        data={matter.data}
        update={update}
        firstTab={firstTab}
        ctx={ctx}
        lock={null}
        onLogin={onLogin}
        onBack={() => void back()}
        status={
          <span className="mt-save" aria-live="polite">
            {save === "saving"
              ? "저장 중…"
              : save === "saved"
                ? "저장됨"
                : save === "failed"
                  ? "저장하지 못했어요"
                  : ""}
          </span>
        }
        banner={<Fail error={error} onLogin={onLogin} />}
        onDelete={() => {
          const id = matter.id;
          if (timer.current) clearTimeout(timer.current);
          pending.current = null;
          setMatter(null);
          void deleteMatter(id).then((r) => {
            if (!r.ok) setError(r.error);
            void refresh();
          });
        }}
      />
    );
  }

  return (
    <>
      <header className="mt-head">
        <p className="mt-eyebrow">사건 진행</p>
        <h1>내 사건 정리</h1>
        <p>사건 자료는 내 계정에 저장돼요. 어느 쪽이 옳은지는 정하지 않아요.</p>
        <form
          className="mt-create"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim() && !busy) void create();
          }}
        >
          <input
            value={title}
            maxLength={MATTER_LIMITS.titleChars}
            placeholder="새 사건 이름 (예: 용역 대금 내용증명)"
            aria-label="새 사건 이름"
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="submit" className="primary" disabled={!title.trim() || busy}>
            사건 만들기
          </button>
        </form>
      </header>
      <Fail error={error} onLogin={onLogin} />

      <section className="mt-section" aria-label="내 사건">
        <Title title="내 사건" />
        {list === null ? (
          <p className="mt-muted" aria-live="polite">
            불러오는 중…
          </p>
        ) : list.length === 0 ? (
          <Empty>
            아직 사건이 없어요. 위에 사건 이름을 적어 만들거나, 가상 사건을 먼저 둘러보세요.
          </Empty>
        ) : (
          <ul className="mt-list">
            {list.map((m) => (
              <li key={m.id} className="mt-item-row">
                <button className="mt-item" disabled={busy} onClick={() => void open(m.id)}>
                  <b>{m.title}</b>
                  <Counts d={m.counts} />
                </button>
                <button
                  className="mt-x"
                  aria-label={`${m.title} 지우기`}
                  onClick={() =>
                    confirm(
                      `'${m.title}' 사건과 담긴 자료를 모두 지워요. 지우면 되돌릴 수 없어요.`,
                      () =>
                        void deleteMatter(m.id).then((r) => {
                          if (!r.ok) setError(r.error);
                          void refresh();
                        }),
                    )
                  }
                >
                  지우기
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {presets}
      {confirmSheet}
    </>
  );
}

// ── 사건 한 건 ──────────────────────────────────────────────

function Board({
  id,
  title,
  data,
  update,
  firstTab = "overview",
  ctx,
  lock,
  onLogin,
  onBack,
  status,
  banner,
  onDelete,
  onImport,
}: {
  id: string;
  title: string;
  data: MatterData;
  update: Update;
  firstTab?: TabKey;
  ctx: Ctx;
  lock: AiLock;
  onLogin: () => void;
  onBack: () => void;
  status?: ReactNode;
  banner?: ReactNode;
  onDelete?: () => void;
  /** 가상 사건을 내 사건으로 가져오기. 실패하면 오류를 돌려준다 */
  onImport?: () => Promise<ApiError | null>;
}) {
  const [tab, setTab] = useState<TabKey>(firstTab);
  const [companySeed, setCompanySeed] = useState<{ name: string; partyId: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const go = (key: TabKey) => {
    setTab(key);
    top.current?.scrollIntoView?.({ block: "start" });
  };
  const common = { data, update, ctx, lock, onLogin, matterId: id };

  return (
    <div ref={top} className="mt-board">
      <header className="mt-bhead">
        <div className="mt-row between">
          <button className="mt-back" onClick={onBack}>
            ← 사건 목록
          </button>
          {status}
        </div>
        <h1>{title}</h1>
        <p className="mt-counts light">
          자료 {data.docs.length} · 사실 {data.facts.length} · 당사자 {data.parties.length} · 쟁점{" "}
          {data.issues.length} · 노트 {data.notes.length}
        </p>
      </header>
      <nav className="mt-tabs" role="tablist" aria-label="사건 단계">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            className={tab === t.key ? "on" : ""}
            onClick={() => setTab(t.key)}
          >
            {t.name}
          </button>
        ))}
      </nav>
      {banner}
      <div role="tabpanel" className="mt-panel">
        {tab === "overview" && (
          <OverviewTab {...common} go={go} onDelete={onDelete} onImport={onImport} />
        )}
        {tab === "docs" && <DocsTab {...common} go={go} />}
        {tab === "facts" && <FactsTab {...common} />}
        {tab === "parties" && (
          <PartiesTab
            {...common}
            onCompany={(p) => {
              setCompanySeed({ name: p.name, partyId: p.id });
              go("company");
            }}
          />
        )}
        {tab === "issues" && <IssuesTab {...common} />}
        {tab === "company" && (
          <CompanyTab key={companySeed?.partyId ?? "company"} {...common} seed={companySeed} />
        )}
        {tab === "summary" && <SummaryTab {...common} />}
      </div>
    </div>
  );
}

type TabProps = {
  matterId: string;
  data: MatterData;
  update: Update;
  ctx: Ctx;
  lock: AiLock;
  onLogin: () => void;
};

// ── 개요 ────────────────────────────────────────────────────

/** 비어 있는 첫 단계로 안내한다. 담긴 항목이 있는지만 보고 내용을 평가하지 않는다 */
function nextStep(d: MatterData): { tab: TabKey; text: string; action: string } {
  if (d.docs.length === 0 && d.facts.length === 0)
    return {
      tab: "docs",
      text: "서류 사진이나 문서를 올리면 AI가 읽어 사실·당사자·요구로 나눠 담아요.",
      action: "자료 올리기",
    };
  if (d.parties.length === 0)
    return {
      tab: "parties",
      text: "누가 누구에게 무엇을 요구하는지 적어 보세요.",
      action: "당사자 열기",
    };
  if (d.issues.length === 0)
    return { tab: "issues", text: "따로 살펴볼 질문을 모아 보세요.", action: "쟁점 열기" };
  return { tab: "summary", text: "찾은 내용을 노트로 계속 덧붙이면 돼요.", action: "노트 열기" };
}

function OverviewTab({
  data,
  update,
  onLogin,
  go,
  onDelete,
  onImport,
}: TabProps & {
  go: (t: TabKey) => void;
  onDelete?: () => void;
  onImport?: () => Promise<ApiError | null>;
}) {
  const next = nextStep(data);
  const [confirm, sheet] = useConfirm();
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<ApiError | null>(null);
  return (
    <section>
      <div className="mt-card lead">
        <p className="mt-label">다음 할 일</p>
        <p>{next.text}</p>
        <button className="ghost" onClick={() => go(next.tab)}>
          {next.action} →
        </button>
      </div>

      <label className="mt-field">
        <span>사건 한 줄 요약</span>
        <textarea
          rows={3}
          value={data.summary}
          maxLength={MATTER_LIMITS.line}
          placeholder="무슨 일인지 짧게 적어 두세요"
          onChange={(e) => update((d) => ({ ...d, summary: e.target.value }))}
        />
      </label>

      <div className="mt-field">
        <span>내 자리</span>
        <div className="mt-chips" role="radiogroup" aria-label="내 자리">
          {(Object.keys(MY_SIDE) as MySide[]).map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={data.mySide === s}
              className={data.mySide === s ? "on" : ""}
              onClick={() => update((d) => ({ ...d, mySide: s }))}
            >
              {MY_SIDE[s]}
            </button>
          ))}
        </div>
      </div>

      {data.demands.length > 0 && (
        <div className="mt-card">
          <p className="mt-label">서류에 적힌 요구</p>
          <ul className="mt-bullets">
            {data.demands.map((x) => (
              <li key={x.id}>
                {x.what}
                {x.due && <em> · {x.due}</em>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {onImport && (
        <div className="mt-card">
          <p>이 가상 사건을 내 계정에 복사해 이어서 정리할 수 있어요.</p>
          <button
            className="primary"
            disabled={importing}
            onClick={async () => {
              setImporting(true);
              setImportError(await onImport());
              setImporting(false);
            }}
          >
            {importing ? "가져오는 중…" : "내 사건으로 가져오기"}
          </button>
          <Fail error={importError} onLogin={onLogin} />
        </div>
      )}

      {onDelete && (
        <button
          className="mt-danger-link"
          onClick={() =>
            confirm("이 사건과 담긴 자료를 모두 지워요. 지우면 되돌릴 수 없어요.", onDelete)
          }
        >
          이 사건 지우기
        </button>
      )}
      {sheet}
    </section>
  );
}

// ── 자료 (서류 읽기) ─────────────────────────────────────────

const ACCEPT = "image/*,application/pdf,.hwp,.hwpx,.docx,.pptx,.xlsx,.txt";

function prepareErrorText(e: string): string {
  if (e === "not_image" || e === "unsupported")
    return "사진·PDF·한글(hwp·hwpx)·워드·파워포인트·엑셀·텍스트 파일만 붙일 수 있어요.";
  if (e === "too_large") return "너무 큰 파일이 있어요. 더 작은 파일로 다시 붙여 주세요.";
  if (e === "empty") return "글을 찾지 못한 문서가 있어요. 사진이나 PDF로 붙여 주세요.";
  return "열 수 없는 파일이 있어요. 암호가 걸린 문서는 PDF나 사진으로 붙여 주세요.";
}

const release = (i: PreparedImage) => {
  if (i.previewUrl) URL.revokeObjectURL(i.previewUrl);
};

function DocsTab({ data, update, lock, onLogin, go }: TabProps & { go: (t: TabKey) => void }) {
  const [items, setItems] = useState<PreparedImage[]>([]);
  const current = useRef<PreparedImage[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [agree, setAgree] = useState({ images: false, sensitive: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [confirm, sheet] = useConfirm();
  const input = useRef<HTMLInputElement>(null);

  const commit = (next: PreparedImage[]) => {
    current.current = next;
    setItems(next);
  };
  // 화면을 떠나면 미리보기 주소를 푼다
  useEffect(
    () => () => {
      for (const i of current.current) release(i);
    },
    [],
  );

  async function add(files: File[]) {
    if (files.length === 0) return;
    setError(null);
    setDone(null);
    setPreparing(true);
    let problem: string | null = null;
    for (const file of files) {
      if (current.current.length >= CASEFILE_LIMITS.maxImages) {
        problem = `사진·문서는 ${CASEFILE_LIMITS.maxImages}개까지 붙일 수 있어요.`;
        break;
      }
      const r = await prepareAttachment(file);
      if (!r.ok) {
        problem = prepareErrorText(r.error);
        continue;
      }
      let item = r.image;
      if (item.kind === "text") {
        const used = current.current.reduce(
          (n, i) => n + (i.kind === "text" ? i.text.length : 0),
          0,
        );
        const left = CASEFILE_LIMITS.maxTextChars - used;
        if (left <= 0) {
          problem = "문서 글이 너무 많아요. 몇 개만 골라 붙여 주세요.";
          continue;
        }
        if (item.text.length > left) {
          item = { ...item, text: item.text.slice(0, left) };
          problem = "문서 글이 길어 앞부분까지만 읽어요.";
        }
      }
      commit([...current.current, item]);
    }
    setPreparing(false);
    if (problem) setError(problem);
  }

  function clear() {
    for (const i of current.current) release(i);
    commit([]);
    setAgree({ images: false, sensitive: false });
  }

  async function read() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const r = await readMatterDocs(current.current);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (!r.data.reading) {
      return setError(aiSkipText(r.data.ai.used ? "model_failed" : r.data.ai.reason));
    }
    const reading = r.data.reading;
    const cited = r.data.citations;
    const pages = current.current.length;
    update((d) => mergeReading(d, reading, pages));
    clear();
    const check = !cited
      ? ""
      : cited.failed
        ? " 법제처 확인을 다 마치지 못해, 확인하지 못한 법령 조문·사건번호는 가려 두었어요."
        : cited.removed > 0
          ? ` 법제처에서 확인되지 않은 법령 조문·사건번호 ${cited.removed}곳은 가리거나 뺐어요.`
          : "";
    setDone(
      `서류를 읽어 사실 ${reading.facts.length}개 · 당사자 ${reading.parties.length} · 요구 ${reading.demands.length}개를 더했어요.${check}`,
    );
  }

  return (
    <section>
      <Title
        title="자료"
        hint="서류를 올리면 AI가 읽어 사실·당사자·요구로 나눠 담아요. 사진·파일은 저장하지 않아요."
      />
      {lock ? (
        <Locked lock={lock} onLogin={onLogin} />
      ) : (
        <div className="mt-card">
          <input
            ref={input}
            className="mt-file"
            type="file"
            accept={ACCEPT}
            multiple
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              void add(files);
            }}
          />
          <button
            className="ghost"
            disabled={busy || preparing}
            onClick={() => input.current?.click()}
          >
            {preparing ? "준비하는 중…" : "사진·문서 고르기"}
          </button>
          <p className="mt-muted small">
            사진과 PDF·한글·워드·파워포인트·엑셀·텍스트를 {CASEFILE_LIMITS.maxImages}개까지 붙일 수
            있어요.
          </p>
          {items.length > 0 && (
            <>
              <ul className="mt-thumbs">
                {items.map((i) => (
                  <li key={i.id}>
                    {i.previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={i.previewUrl} alt="붙인 사진" />
                    ) : (
                      <span className="mt-doc">{i.kind === "pdf" ? "PDF" : "문서"}</span>
                    )}
                    <button
                      aria-label="빼기"
                      disabled={busy}
                      onClick={() => {
                        release(i);
                        commit(current.current.filter((x) => x.id !== i.id));
                      }}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <label className="mt-check">
                <input
                  type="checkbox"
                  checked={agree.images}
                  onChange={(e) => setAgree({ ...agree, images: e.target.checked })}
                />
                <span>
                  서류 사진·PDF·문서를 AI에게 보내 읽는 데 동의해요. 사진·PDF에는 이름·주소가
                  가려지지 않은 채 들어 있어요. 문서는 글만 꺼내 개인정보를 가린 뒤 보내요.
                </span>
              </label>
              <label className="mt-check">
                <input
                  type="checkbox"
                  checked={agree.sensitive}
                  onChange={(e) => setAgree({ ...agree, sensitive: e.target.checked })}
                />
                <span>서류에 든 건강·범죄경력 같은 민감정보 처리에 동의해요.</span>
              </label>
              <p className="mt-muted small">
                읽은 내용 가운데 이름은 본인 사건 정리를 위해 그대로 두고, 연락처·등록번호·주소는
                가려서 계정에 저장해요.
              </p>
              <button
                className="primary block"
                disabled={busy || preparing || !agree.images || !agree.sensitive}
                onClick={() => void read()}
              >
                {busy ? "읽는 중… (1~2분)" : `서류 ${items.length}개 읽기 (AI)`}
              </button>
            </>
          )}
          <Fail error={error} onLogin={onLogin} />
          {done && (
            <div role="status" className="mt-done">
              <p>{done}</p>
              <div className="mt-row">
                <button className="textbtn" onClick={() => go("facts")}>
                  사실 흐름 보기
                </button>
                <button className="textbtn" onClick={() => go("parties")}>
                  당사자 보기
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {data.docs.length === 0 ? (
        <Empty>아직 읽은 서류가 없어요.</Empty>
      ) : (
        <ul className="mt-stack">
          {data.docs.map((d) => {
            const facts = data.facts.filter((f) => f.docId === d.id).length;
            const demands = data.demands.filter((x) => x.docId === d.id).length;
            return (
              <li key={d.id} className="mt-card">
                <div className="mt-row between top">
                  <b className="mt-name">{d.title || d.type}</b>
                  <button
                    className="mt-x"
                    onClick={() =>
                      confirm("이 서류와 그 서류에서 나온 사실·요구·조항을 함께 지워요.", () =>
                        update((x) => ({
                          ...x,
                          docs: x.docs.filter((y) => y.id !== d.id),
                          facts: x.facts.filter((y) => y.docId !== d.id),
                          demands: x.demands.filter((y) => y.docId !== d.id),
                          clauses: x.clauses.filter((y) => y.docId !== d.id),
                        })),
                      )
                    }
                  >
                    지우기
                  </button>
                </div>
                <p className="mt-muted small">
                  {[d.type, d.date, `${d.pages}장`, `사실 ${facts} · 요구 ${demands}`]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <AiTag />
                {d.gist && <p>{d.gist}</p>}
                {d.body && (
                  <details className="mt-fold">
                    <summary>원본 보기 (가상 서류)</summary>
                    <pre>{d.body}</pre>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data.docs.length > 0 && (
        <p className="mt-muted small">
          AI가 서류에서 읽은 내용이에요. 날짜·금액·이름은 원문과 대조해 주세요.
        </p>
      )}
      {sheet}
    </section>
  );
}

// ── 사실 흐름 ───────────────────────────────────────────────

function FactsTab({ data, update, ctx }: TabProps) {
  const [when, setWhen] = useState("");
  const [what, setWhat] = useState("");
  const facts = sortFacts(data.facts);
  return (
    <section>
      <Title
        title="사실 흐름"
        hint="날짜가 있는 사실은 날짜순으로 놓여요. 서류의 주장은 누가 적었는지와 함께 담아 두세요."
      />
      {facts.length === 0 ? (
        <Empty>아직 담긴 사실이 없어요. 서류를 읽거나 아래에 직접 적어 주세요.</Empty>
      ) : (
        <ol className="mt-flow">
          {facts.map((f) => (
            <li key={f.id}>
              <div className="mt-row between top">
                <span className="mt-when">{f.when || "날짜 없음"}</span>
                <button
                  className="mt-x"
                  onClick={() =>
                    update((d) => ({ ...d, facts: d.facts.filter((x) => x.id !== f.id) }))
                  }
                >
                  빼기
                </button>
              </div>
              <p>{f.what}</p>
              {f.docId && <p className="mt-muted small">서류: {docTitle(data, f.docId)}</p>}
            </li>
          ))}
        </ol>
      )}
      <form
        className="mt-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!what.trim()) return;
          update((d) => ({
            ...d,
            facts: [
              ...d.facts,
              { id: newId(), when: when.trim(), what: what.trim(), docId: null },
            ].slice(0, MATTER_LIMITS.facts),
          }));
          setWhen("");
          setWhat("");
        }}
      >
        <p className="mt-label">사실 더하기</p>
        <input
          value={when}
          maxLength={MATTER_LIMITS.short}
          placeholder="언제 (예: 2026-03-05)"
          aria-label="언제"
          onChange={(e) => setWhen(e.target.value)}
        />
        <textarea
          rows={2}
          value={what}
          maxLength={MATTER_LIMITS.line}
          placeholder="무슨 일이 있었는지"
          aria-label="무슨 일"
          onChange={(e) => setWhat(e.target.value)}
        />
        <button type="submit" className="ghost" disabled={!what.trim()}>
          더하기
        </button>
      </form>

      {data.clauses.length > 0 && (
        <div className="mt-card">
          <p className="mt-label">서류에 든 조항</p>
          <p className="mt-muted small">서류에 적힌 그대로예요. 원문과 대조하기 전이에요.</p>
          <ul className="mt-bullets">
            {data.clauses.map((c) => (
              <li key={c.id}>
                <b>{c.ref}</b> {c.gist}{" "}
                {c.url && (
                  <Out href={c.url} online={ctx.online} className="textlink">
                    법제처
                  </Out>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// ── 당사자 (구조도를 세로 목록으로) ───────────────────────────

function PartiesTab({
  data,
  update,
  onCompany,
}: TabProps & { onCompany: (p: MatterParty) => void }) {
  const [confirm, sheet] = useConfirm();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<MatterKind>("person");
  const [side, setSide] = useState<MatterSide>("claimant");
  const [role, setRole] = useState("");
  const [rel, setRel] = useState({ from: "", to: "", label: "" });
  const nameOf = (pid: string) => data.parties.find((p) => p.id === pid)?.name ?? "";

  return (
    <section>
      <Title
        title="당사자"
        hint="서류에 적힌 자리(요구하는 쪽·받는 쪽·그 밖)대로 놓아요. 누가 옳은지는 정하지 않아요."
      />
      {data.parties.length === 0 && (
        <Empty>아직 당사자가 없어요. 서류를 읽거나 아래에 더해 주세요.</Empty>
      )}
      {MATTER_SIDES.map((s) => {
        const group = data.parties.filter((p) => p.side === s);
        if (group.length === 0) return null;
        return (
          <div key={s} className="mt-group">
            <p className="mt-label">{MATTER_SIDE_LABEL[s]}</p>
            <ul className="mt-stack">
              {group.map((p) => {
                const out = data.relations.filter((r) => r.from === p.id);
                return (
                  <li key={p.id} className="mt-card">
                    <div className="mt-row between top">
                      <div>
                        <b className="mt-name">{p.name}</b>
                        <span className="mt-kind">{MATTER_KIND_LABEL[p.kind]}</span>
                      </div>
                      <button
                        className="mt-x"
                        onClick={() =>
                          confirm(`'${p.name}'과 이어진 관계를 함께 지워요.`, () =>
                            update((d) => ({
                              ...d,
                              parties: d.parties.filter((x) => x.id !== p.id),
                              relations: d.relations.filter(
                                (r) => r.from !== p.id && r.to !== p.id,
                              ),
                            })),
                          )
                        }
                      >
                        지우기
                      </button>
                    </div>
                    <input
                      value={p.role}
                      maxLength={MATTER_LIMITS.short}
                      placeholder="서류에 적힌 역할 (발신, 수탁사 등)"
                      aria-label={`${p.name} 역할`}
                      onChange={(e) =>
                        update((d) => ({
                          ...d,
                          parties: d.parties.map((x) =>
                            x.id === p.id ? { ...x, role: e.target.value } : x,
                          ),
                        }))
                      }
                    />
                    {p.note && <p className="mt-muted small">{p.note}</p>}
                    {out.length > 0 && (
                      <ul className="mt-rels">
                        {out.map((r) => (
                          <li key={r.id}>
                            <span>
                              → {nameOf(r.to)}
                              {r.label && <em> · {r.label}</em>}
                            </span>
                            <button
                              className="mt-x"
                              aria-label="관계 빼기"
                              onClick={() =>
                                update((d) => ({
                                  ...d,
                                  relations: d.relations.filter((x) => x.id !== r.id),
                                }))
                              }
                            >
                              빼기
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {(p.kind === "business" || p.kind === "agency") && (
                      <button className="textbtn" onClick={() => onCompany(p)}>
                        이 회사·기관 조사하기
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}

      <form
        className="mt-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          update((d) => ({
            ...d,
            parties: [
              ...d.parties,
              { id: newId(), name: name.trim(), kind, side, role: role.trim(), note: "" },
            ].slice(0, MATTER_LIMITS.parties),
          }));
          setName("");
          setRole("");
        }}
      >
        <p className="mt-label">당사자 더하기</p>
        <input
          value={name}
          maxLength={MATTER_LIMITS.short}
          placeholder="이름 또는 회사 이름"
          aria-label="당사자 이름"
          onChange={(e) => setName(e.target.value)}
        />
        <div className="mt-row gap">
          <select
            value={kind}
            aria-label="종류"
            onChange={(e) => setKind(e.target.value as MatterKind)}
          >
            {MATTER_KINDS.map((k) => (
              <option key={k} value={k}>
                {MATTER_KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <select
            value={side}
            aria-label="자리"
            onChange={(e) => setSide(e.target.value as MatterSide)}
          >
            {MATTER_SIDES.map((s) => (
              <option key={s} value={s}>
                {MATTER_SIDE_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
        <input
          value={role}
          maxLength={MATTER_LIMITS.short}
          placeholder="역할 (선택)"
          aria-label="역할"
          onChange={(e) => setRole(e.target.value)}
        />
        <button type="submit" className="ghost" disabled={!name.trim()}>
          더하기
        </button>
      </form>

      {data.parties.length >= 2 && (
        <form
          className="mt-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!rel.from || !rel.to || rel.from === rel.to) return;
            update((d) => ({
              ...d,
              relations: [
                ...d.relations,
                { id: newId(), from: rel.from, to: rel.to, label: rel.label.trim() },
              ].slice(0, MATTER_LIMITS.relations),
            }));
            setRel({ from: "", to: "", label: "" });
          }}
        >
          <p className="mt-label">관계 잇기</p>
          <select
            value={rel.from}
            aria-label="누가"
            onChange={(e) => setRel({ ...rel, from: e.target.value })}
          >
            <option value="">누가</option>
            {data.parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={rel.to}
            aria-label="누구에게"
            onChange={(e) => setRel({ ...rel, to: e.target.value })}
          >
            <option value="">누구에게</option>
            {data.parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            value={rel.label}
            maxLength={MATTER_LIMITS.short}
            placeholder="무엇을 (예: 대금 지급 요구)"
            aria-label="관계"
            onChange={(e) => setRel({ ...rel, label: e.target.value })}
          />
          <button
            type="submit"
            className="ghost"
            disabled={!rel.from || !rel.to || rel.from === rel.to}
          >
            잇기
          </button>
        </form>
      )}
      {sheet}
    </section>
  );
}

// ── 쟁점 ────────────────────────────────────────────────────

function IssuesTab({ matterId, data, update, ctx, lock, onLogin }: TabProps) {
  const [title, setTitle] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [confirm, sheet] = useConfirm();
  const enough = data.facts.length > 0 || data.summary.trim().length > 0;

  async function organize() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await organizeIssues(matterId, composeIssueText(data), personNamesOf(data));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (!r.data.ai.used) return setError(aiSkipText(r.data.ai.reason));
    const found = r.data.issues;
    const unknowns = r.data.unknowns;
    update((d) => ({
      ...d,
      issues: [
        ...d.issues,
        ...found.map((i) => ({
          id: newId(),
          title: i.title,
          detail: "",
          points: i.points,
          unknowns: [],
          byAi: true,
        })),
        ...(unknowns.length > 0
          ? [
              {
                id: newId(),
                title: "자료에 적히지 않아 확인이 필요한 사실",
                detail: "",
                points: [],
                unknowns,
                byAi: true,
              },
            ]
          : []),
      ].slice(0, MATTER_LIMITS.issues),
    }));
    setAgree(false);
    if (found.length === 0)
      setError("정리할 쟁점을 찾지 못했어요. 사실관계를 더 채운 뒤 다시 해 주세요.");
  }

  return (
    <section>
      <Title
        title="쟁점"
        hint="따로 살펴볼 질문을 모으는 곳이에요. 어느 쪽이 옳은지, 결과가 어떻게 될지는 정하지 않아요."
      />
      {lock ? (
        <Locked lock={lock} onLogin={onLogin} />
      ) : (
        <div className="mt-card">
          <p className="small">
            AI 정리는 이름·연락처를 가린 사건 글을 보내 쟁점을 나누고, 법제처에서 찾은 법령·판례
            가운데 인용을 확인한 내용만 붙여요.
          </p>
          <label className="mt-check">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>가린 사건 글을 AI와 법제처 검색으로 보내는 데 동의해요.</span>
          </label>
          <button
            className="primary block"
            disabled={busy || !agree || !enough}
            onClick={() => void organize()}
          >
            {busy ? "정리하는 중… (1~2분)" : "쟁점 정리 (AI)"}
          </button>
          {!enough && <p className="mt-muted small">사실 흐름이나 사건 요약이 있어야 해요.</p>}
          <Fail error={error} onLogin={onLogin} />
        </div>
      )}

      {data.issues.length === 0 ? (
        <Empty>아직 쟁점이 없어요. AI로 정리하거나 아래에 직접 적어 주세요.</Empty>
      ) : (
        <ul className="mt-stack">
          {data.issues.map((i, n) => (
            <li key={i.id} className="mt-card">
              <div className="mt-row between top">
                <textarea
                  className="mt-issue-title"
                  aria-label={`쟁점 ${n + 1}`}
                  rows={2}
                  value={i.title}
                  maxLength={MATTER_LIMITS.line}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      issues: d.issues.map((x) =>
                        x.id === i.id ? { ...x, title: e.target.value } : x,
                      ),
                    }))
                  }
                />
                <button
                  className="mt-x"
                  onClick={() =>
                    confirm("이 쟁점과 메모를 지워요.", () =>
                      update((d) => ({ ...d, issues: d.issues.filter((x) => x.id !== i.id) })),
                    )
                  }
                >
                  지우기
                </button>
              </div>
              {i.byAi && <AiTag />}
              {i.points.length > 0 && (
                <details className="mt-fold" open>
                  <summary>법제처에서 확인한 근거 {i.points.length}</summary>
                  <ul className="mt-points">
                    {i.points.map((p, k) => (
                      <li key={k}>
                        <p>{p.text}</p>
                        <Out href={p.url} online={ctx.online} className="textlink">
                          {p.label}
                        </Out>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {i.unknowns.length > 0 && (
                <ul className="mt-bullets">
                  {i.unknowns.map((u, k) => (
                    <li key={k}>{u}</li>
                  ))}
                </ul>
              )}
              <textarea
                rows={2}
                aria-label={`쟁점 ${n + 1} 메모`}
                maxLength={MATTER_LIMITS.body}
                placeholder="메모 (관련 사실, 확인할 자료 등)"
                value={i.detail}
                onChange={(e) =>
                  update((d) => ({
                    ...d,
                    issues: d.issues.map((x) =>
                      x.id === i.id ? { ...x, detail: e.target.value } : x,
                    ),
                  }))
                }
              />
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          update((d) => ({
            ...d,
            issues: [
              ...d.issues,
              {
                id: newId(),
                title: title.trim(),
                detail: "",
                points: [],
                unknowns: [],
                byAi: false,
              },
            ].slice(0, MATTER_LIMITS.issues),
          }));
          setTitle("");
        }}
      >
        <p className="mt-label">쟁점 더하기</p>
        <input
          value={title}
          maxLength={MATTER_LIMITS.line}
          placeholder="살펴볼 질문 (예: 계약 종료 뒤 삭제 의무는 누구에게 있는지)"
          aria-label="새 쟁점"
          onChange={(e) => setTitle(e.target.value)}
        />
        <button type="submit" className="ghost" disabled={!title.trim()}>
          더하기
        </button>
      </form>
      {sheet}
    </section>
  );
}

// ── 노트 더하기 ──────────────────────────────────────────────

const addNoteTo = (update: Update) => (note: Omit<MatterNote, "id" | "at">) =>
  update((d) => ({
    ...d,
    notes: [...d.notes, { ...note, id: newId(), at: new Date().toISOString() }].slice(
      -MATTER_LIMITS.notes,
    ),
  }));

// ── 기업 조사 ───────────────────────────────────────────────

function CompanyTab({
  matterId,
  data,
  update,
  ctx,
  lock,
  onLogin,
  seed,
}: TabProps & { seed: { name: string; partyId: string } | null }) {
  const [name, setName] = useState(seed?.name ?? "");
  // 회사·기관 이름이라는 사용자 확인 — 표지 없는 이름은 서버가 이 확인 없이 보내지 않는다 (개인 조사 금지)
  const [isBusiness, setIsBusiness] = useState(false);
  const [links, setLinks] = useState("");
  const [pasted, setPasted] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [result, setResult] = useState<CompanyResult | null>(null);
  const [saved, setSaved] = useState(false);
  const urls = links
    .split(/\s+/)
    .map((u) => u.trim())
    .filter(Boolean);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setSaved(false);
    const r = await researchCompany({
      matterId,
      name: name.trim(),
      isBusiness,
      urls,
      pasted,
      personNames: personNamesOf(data),
      consent,
    });
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === "CONSENT_REQUIRED") {
        setConsent(true);
        return setError(
          "붙여 넣은 글에 건강·범죄경력 같은 민감한 내용이 보여요. AI에게 보내려면 버튼을 한 번 더 눌러 주세요.",
        );
      }
      const fields = r.error.details?.fields;
      if (r.error.code === "VALIDATION_ERROR" && Array.isArray(fields) && fields.includes("urls"))
        return setError(
          `링크는 http로 시작하는 공개 주소 ${COMPANY_LIMITS.urls}개까지 넣을 수 있어요.`,
        );
      return setError(r.error);
    }
    if (!r.data.ai.used) setError(aiSkipText(r.data.ai.reason));
    setResult(r.data);
  }

  const report = result?.report ?? null;
  return (
    <section>
      <Title
        title="기업 조사"
        hint="무엇을 하는 회사인지, 주력 상품과 매출 방식을 공개 자료에서 찾아 출처와 함께 정리해요. 평가나 전망은 넣지 않아요."
      />
      {lock ? (
        <Locked lock={lock} onLogin={onLogin} />
      ) : (
        <div className="mt-card">
          <label className="mt-field">
            <span>회사 이름</span>
            <input
              value={name}
              maxLength={COMPANY_LIMITS.nameChars}
              placeholder="예: 주식회사 ○○"
              onChange={(e) => {
                setName(e.target.value);
                setIsBusiness(false);
              }}
            />
          </label>
          <label className="mt-check">
            <input
              type="checkbox"
              checked={isBusiness}
              onChange={(e) => setIsBusiness(e.target.checked)}
            />
            <span>회사·기관 이름이에요. 사람(대표자·임직원·유명인 등)의 이름이 아니에요.</span>
          </label>
          <label className="mt-field">
            <span>참고할 링크 (선택, {COMPANY_LIMITS.urls}개까지 · 한 줄에 하나)</span>
            <textarea
              rows={2}
              value={links}
              placeholder="회사 홈페이지, 소개 글, 기사 주소"
              onChange={(e) => setLinks(e.target.value)}
            />
          </label>
          <details className="mt-fold">
            <summary>읽히지 않는 글은 본문 붙여 넣기 (선택)</summary>
            <textarea
              rows={4}
              value={pasted}
              maxLength={COMPANY_LIMITS.pastedChars}
              aria-label="붙여 넣은 글"
              placeholder="자동으로 읽을 수 없는 글은 본문을 복사해 붙여 주세요. 이름·연락처는 가린 뒤 AI에게 보내요."
              onChange={(e) => setPasted(e.target.value)}
            />
          </details>
          <button
            className="primary block"
            disabled={
              busy || !isBusiness || name.trim().length < 2 || urls.length > COMPANY_LIMITS.urls
            }
            onClick={() => void run()}
          >
            {busy ? "찾는 중… (1~2분)" : "기업 조사 (AI)"}
          </button>
          <p className="mt-muted small">회사만 조사해요. 개인은 조사하지 않아요.</p>
          <Fail error={error} onLogin={onLogin} />
        </div>
      )}

      {result && (
        <div className="mt-card">
          {report && (
            <>
              <div className="mt-row between top">
                <b className="mt-name">{name.trim()}</b>
                <button
                  className="ghost sm"
                  disabled={saved}
                  onClick={() => {
                    addNoteTo(update)({
                      title: `${name.trim()} 기업 조사`,
                      body: companyNoteBody(report),
                      kind: "company",
                      refs: seed && seed.name === name.trim() ? [seed.partyId] : [],
                      sources: [...result.sources, ...result.found].slice(0, MATTER_LIMITS.sources),
                      byAi: true,
                    });
                    setSaved(true);
                  }}
                >
                  {saved ? "노트에 저장했어요" : "노트로 저장"}
                </button>
              </div>
              <AiTag />
              <p className="mt-muted small">{result.sourceNotice}</p>
              <Row title="무엇을 하는 회사인가" text={report.overview} />
              <Row title="주력 제품·서비스" items={report.products} />
              <Row title="매출·판매 방식" text={report.business} />
              <Row title="핵심 기술·아이템" items={report.items} />
              <Row title="기본 정보" items={report.basics} />
              <Row title="자료에서 확인하지 못한 것" items={report.unknowns} />
            </>
          )}
          {result.unread.length > 0 && (
            <p className="mt-lock">
              읽지 못한 링크가 있어요: {result.unread.join(", ")}. 자동으로 읽는 것을 막아 둔
              사이트일 수 있어요. 본문을 복사해 붙여 넣기 칸에 넣고 다시 조사해 주세요.
            </p>
          )}
          <Sources title="읽은 페이지" items={result.sources} online={ctx.online} />
          <Sources
            title="검색에서 나온 페이지 (모두 읽었다는 뜻은 아니에요)"
            items={result.found}
            online={ctx.online}
          />
          <Sources
            title="공식 자료·바로 가기"
            items={result.links.map((l) => ({ title: l.label, url: l.url }))}
            online={ctx.online}
          />
        </div>
      )}
    </section>
  );
}

function Row({ title, text, items }: { title: string; text?: string; items?: string[] }) {
  if (!text && (!items || items.length === 0)) return null;
  return (
    <div className="mt-rowblock">
      <p className="mt-label">{title}</p>
      {text && <p>{text}</p>}
      {items && items.length > 0 && (
        <ul className="mt-bullets">
          {items.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Sources({
  title,
  items,
  online,
}: {
  title: string;
  items: { title: string; url: string }[];
  online: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <details className="mt-fold">
      <summary>
        {title} {items.length}
      </summary>
      <ul className="mt-links">
        {items.map((s) => (
          <li key={s.url}>
            <Out href={s.url} online={online} className="textlink">
              {s.title || s.url}
            </Out>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ── 요약·노트 ───────────────────────────────────────────────

function SummaryTab({ matterId, data, update, ctx, lock, onLogin }: TabProps) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [confirm, sheet] = useConfirm();
  const addNote = addNoteTo(update);

  async function run() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setLines([]);
    setSaved(false);
    const r = await summarizeText(matterId, text, personNamesOf(data), consent);
    setBusy(false);
    if (!r.ok) {
      if (r.error.code === "CONSENT_REQUIRED") {
        setConsent(true);
        return setError(
          "건강·범죄경력 같은 민감한 내용이 보여요. AI에게 보내려면 버튼을 한 번 더 눌러 주세요.",
        );
      }
      setConsent(false);
      return setError(r.error);
    }
    setConsent(false);
    if (!r.data.ai.used) setError(aiSkipText(r.data.ai.reason));
    setLines(r.data.lines);
  }

  return (
    <section>
      <Title
        title="찾은 글 줄이기"
        hint="기사나 자료의 글을 붙여 넣으면 노트에 넣기 좋게 줄여요. 이름·연락처는 가린 뒤 AI에게 보내요."
      />
      <div className="mt-card">
        <input
          value={title}
          maxLength={MATTER_LIMITS.short}
          placeholder="노트 제목 (예: ○○ 기사 요약)"
          aria-label="노트 제목"
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          rows={4}
          value={text}
          maxLength={COMPANY_LIMITS.pastedChars}
          placeholder="줄일 글이나 메모를 적어 주세요"
          aria-label="줄일 글"
          onChange={(e) => setText(e.target.value)}
        />
        {lock ? (
          <Locked lock={lock} onLogin={onLogin} />
        ) : (
          <button
            className="primary block"
            disabled={busy || text.trim().length < 20}
            onClick={() => void run()}
          >
            {busy ? "줄이는 중…" : consent ? "동의하고 줄이기 (AI)" : "줄이기 (AI)"}
          </button>
        )}
        <button
          className="ghost"
          disabled={text.trim().length < 2}
          onClick={() => {
            addNote({
              title: title.trim() || "메모",
              body: text.trim(),
              kind: "memo",
              refs: [],
              sources: [],
              byAi: false,
            });
            setText("");
            setTitle("");
          }}
        >
          줄이지 않고 그대로 노트에
        </button>
        <Fail error={error} onLogin={onLogin} />
        {lines.length > 0 && (
          <div className="mt-done">
            <AiTag />
            <ul className="mt-bullets">
              {lines.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
            <button
              className="ghost sm"
              disabled={saved}
              onClick={() => {
                addNote({
                  title: title.trim() || "요약",
                  body: lines.map((l) => `- ${l}`).join("\n"),
                  kind: "summary",
                  refs: [],
                  sources: [],
                  byAi: true,
                });
                setSaved(true);
              }}
            >
              {saved ? "노트에 저장했어요" : "노트로 저장"}
            </button>
          </div>
        )}
      </div>

      <Title title={`노트 ${data.notes.length}`} />
      {data.notes.length === 0 ? (
        <Empty>찾은 내용은 노트로 여기에 차곡차곡 쌓여요.</Empty>
      ) : (
        <ul className="mt-stack">
          {[...data.notes].reverse().map((n) => (
            <li key={n.id} className="mt-card">
              <div className="mt-row between top">
                <div>
                  <b className="mt-name">{n.title}</b>
                  <span className="mt-kind">{NOTE_KIND_LABEL[n.kind]}</span>
                </div>
                <button
                  className="mt-x"
                  onClick={() =>
                    confirm("이 노트를 지워요.", () =>
                      update((d) => ({ ...d, notes: d.notes.filter((x) => x.id !== n.id) })),
                    )
                  }
                >
                  지우기
                </button>
              </div>
              {n.byAi && <AiTag />}
              <details className="mt-fold">
                <summary>내용 보기</summary>
                <pre>{n.body}</pre>
                {n.sources.length > 0 && (
                  <ul className="mt-links">
                    {n.sources.map((s) => (
                      <li key={s.url}>
                        <Out href={s.url} online={ctx.online} className="textlink">
                          {s.title || s.url}
                        </Out>
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}
      {sheet}
    </section>
  );
}
