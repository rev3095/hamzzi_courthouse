// 소개 메뉴 (DEC-051): 소개·기능 가이드·향후 계획·개발자 문의. 문안은 웹과 같은 고정 문안(lib/about/content.ts)이고 AI를 부르지 않는다.
// 문의는 POST /contact — 서버가 개인정보를 가린 뒤 메일로 보내고 저장하지 않는다. 메일 발송이 꺼져 있으면 메일 앱으로 바꾼다.
import { useState } from "react";
import {
  ABOUT_NOTICE,
  DEVELOPER,
  ENGINE_KEEPS,
  ENGINE_STEPS,
  FEATURES,
  INTRO,
  INTRO_LEAD,
  NOT_CHARGED,
  ROADMAP_CHECKS,
  ROADMAP_LEAD,
  ROADMAP_NOTICE,
  SCHEDULE,
  SERVICE_STEPS,
  type AboutSection,
  type RoadmapStep,
} from "@/lib/about/content";
import {
  CONTACT_LIMITS,
  CONTACT_NOTICE,
  CONTACT_TOPICS,
  type ContactTopic,
} from "@/lib/contact/policy";
import { WEB_URL } from "@/lib/reader/source";
import { errorText, sendContact } from "./api";
import type { AboutPage, Ctx } from "./nav";
import { Icon } from "./ornament";
import { Eyebrow, Notice, Out } from "./ui";

export const ABOUT_TABS: { key: AboutPage; label: string }[] = [
  { key: "intro", label: "소개" },
  { key: "features", label: "기능 가이드" },
  { key: "roadmap", label: "향후 계획" },
  { key: "developer", label: "개발자·문의" },
];

function Sections({ list }: { list: AboutSection[] }) {
  return (
    <>
      {list.map((s) => (
        <section key={s.title} className="card">
          <h2>{s.title}</h2>
          {s.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
          {s.list && (
            <ul className="checks">
              {s.list.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}

function Steps({ steps }: { steps: RoadmapStep[] }) {
  return (
    <ol className="flow">
      {steps.map((s) => (
        <li key={s.title} className={s.current ? "now" : ""}>
          <time>{s.tag}</time>
          <p>
            <b>{s.title}</b> {s.body}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function AboutScreen({ ctx, page }: { ctx: Ctx; page: AboutPage }) {
  return (
    <>
      <div className="chips scrollx" role="tablist" aria-label="소개 메뉴">
        {ABOUT_TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={page === t.key}
            className={page === t.key ? "on" : ""}
            onClick={() => ctx.go({ name: "about", page: t.key })}
          >
            {t.label}
          </button>
        ))}
      </div>

      {page === "intro" && (
        <>
          <section className="card lead">
            <Eyebrow>햄찌법원 소개</Eyebrow>
            <p>{INTRO_LEAD}</p>
          </section>
          <Sections list={INTRO} />
        </>
      )}

      {page === "features" && (
        <>
          {FEATURES.map((f) => (
            <details key={f.id} className="card fold">
              <summary>
                <b>{f.title}</b>
                <span>{f.summary}</span>
              </summary>
              {f.lines.map((l) => (
                <p key={l}>{l}</p>
              ))}
            </details>
          ))}
        </>
      )}

      {page === "roadmap" && (
        <>
          <section className="card lead">
            <p>{ROADMAP_LEAD}</p>
            <p className="muted small">{ROADMAP_NOTICE}</p>
          </section>
          <section className="card">
            <h2>답변 엔진</h2>
            <Steps steps={ENGINE_STEPS} />
          </section>
          <Sections list={ENGINE_KEEPS} />
          <section className="card">
            <h2>서비스</h2>
            <Steps steps={SERVICE_STEPS} />
            <p className="muted small">{NOT_CHARGED}</p>
          </section>
          {SCHEDULE.map((t) => (
            <section key={t.track} className="card">
              <h2>{t.track}</h2>
              <ol className="flow">
                {t.items.map((i) => (
                  <li key={i.when + i.what}>
                    <time>{i.when}</time>
                    <p>{i.what}</p>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <Sections list={ROADMAP_CHECKS} />
        </>
      )}

      {page === "developer" && (
        <>
          <Sections list={DEVELOPER} />
          <ContactForm ctx={ctx} />
        </>
      )}

      <Notice>{ABOUT_NOTICE}</Notice>
      <div className="links">
        <Out href={`${WEB_URL}/privacy`} online={ctx.online}>
          개인정보처리방침
        </Out>
        <Out href={`${WEB_URL}/terms`} online={ctx.online}>
          이용약관
        </Out>
      </div>
    </>
  );
}

function ContactForm({ ctx }: { ctx: Ctx }) {
  const [topic, setTopic] = useState<ContactTopic>("service");
  const [body, setBody] = useState("");
  const [reply, setReply] = useState("");
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "sending" }
    | { kind: "sent"; masked: number }
    | { kind: "mail"; href: string }
    | { kind: "error"; text: string }
  >({ kind: "idle" });
  const live = ctx.net === "live";
  const len = body.trim().length;

  const submit = async () => {
    setState({ kind: "sending" });
    const r = await sendContact({ topic, body, ...(reply.trim() && { replyTo: reply.trim() }) });
    if (!r.ok) return setState({ kind: "error", text: errorText(r.error) });
    if (r.data.status === "sent") return setState({ kind: "sent", masked: r.data.maskedCount });
    if (r.data.fallback) return setState({ kind: "mail", href: r.data.fallback });
    setState({ kind: "error", text: "지금은 문의를 보내지 못했어요. 잠시 뒤에 다시 해 주세요." });
  };

  return (
    <section className="card">
      <Eyebrow>문의 남기기</Eyebrow>
      <h2>개발자에게 보내기</h2>
      <p className="muted small">{CONTACT_NOTICE}</p>
      <div className="chips wrap">
        {(Object.keys(CONTACT_TOPICS) as ContactTopic[]).map((k) => (
          <button key={k} className={topic === k ? "on" : ""} onClick={() => setTopic(k)}>
            {CONTACT_TOPICS[k]}
          </button>
        ))}
      </div>
      <label className="field">
        <span>내용</span>
        <textarea
          rows={6}
          maxLength={CONTACT_LIMITS.bodyMax}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <i className="count">
          {body.length}/{CONTACT_LIMITS.bodyMax}
        </i>
      </label>
      <label className="field">
        <span>답장 받을 이메일 (적지 않아도 돼요)</span>
        <input
          type="email"
          inputMode="email"
          maxLength={CONTACT_LIMITS.replyMax}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
      </label>
      {state.kind === "sent" && (
        <p className="ok">
          보냈어요.
          {state.masked > 0 ? ` 개인정보로 보이는 ${state.masked}곳은 가리고 보냈어요.` : ""}
        </p>
      )}
      {state.kind === "mail" && (
        <a className="primary block" href={state.href}>
          메일 앱으로 보내기 <Icon name="link" size={14} />
        </a>
      )}
      {state.kind === "error" && (
        <p role="alert" className="warn">
          {state.text}
        </p>
      )}
      <button
        className="primary block"
        disabled={!live || len < CONTACT_LIMITS.bodyMin || state.kind === "sending"}
        onClick={() => void submit()}
      >
        {state.kind === "sending" ? "보내는 중…" : "문의 보내기"}
      </button>
      {!live && <p className="muted small">서버에 닿아야 보낼 수 있어요.</p>}
    </section>
  );
}
