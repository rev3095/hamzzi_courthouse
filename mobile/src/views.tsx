// 답변 결과에 붙는 그림 (웹 DeepMapView·MaterialsView·ExampleSides를 앱 화면에 맞게 줄였다).
// 모두 결과 데이터로 코드가 그리고 모델을 더 부르지 않는다. 승패·유불리·증거 가치를 판단하지 않는다 (절대 규칙 2).
import { useState } from "react";
import { CASE_KINDS, CASE_SIDES } from "@/lib/ai/deep-policy";
import type { DemoAnalysisResult } from "@/lib/citations/policy";
import type { ExampleGuide, ExampleSide } from "@/lib/demo/policy";
import { MATERIAL_TIPS } from "@/lib/materials/tips";
import { Eyebrow, sourceLabel } from "./ui";

const ROMAN = ["Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ", "Ⅴ", "Ⅵ", "Ⅶ", "Ⅷ"];
const numOf = (n: number) => ROMAN[n] ?? String(n + 1);

/** DeepSearch 사건 구조 (DEC-038·062): 당사자·사실 흐름·쟁점·준비 자료·더 확인할 사실 */
export function DeepMapView({ result }: { result: DemoAnalysisResult }) {
  const deep = result.deep;
  if (!deep) return null;
  const points = result.answer.points;
  return (
    <section className="card deepmap">
      <Eyebrow>DeepSearch · 사건 구조</Eyebrow>
      <h2>사건을 정리했어요</h2>
      {deep.plan && deep.plan.kinds.length > 0 && (
        <div className="chips wrap static">
          {deep.plan.kinds.map((k) => (
            <span key={k} className="pill">
              {CASE_KINDS[k]}
            </span>
          ))}
        </div>
      )}
      {deep.parties.length > 0 && (
        <>
          <h3>당사자</h3>
          <ul className="parties">
            {deep.parties.map((p) => {
              const side = deep.plan?.sides.find((s) => s.party === p.label);
              return (
                <li key={p.label}>
                  <b>{p.label}</b>
                  <span>{p.role}</span>
                  {side && <em>{CASE_SIDES[side.side]}</em>}
                  {side && side.actions.length > 0 && (
                    <ul>
                      {side.actions.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {deep.events.length > 0 && (
        <>
          <h3>사실관계 흐름</h3>
          <ol className="flow">
            {deep.events.map((e, i) => (
              <li key={i}>
                <time>{e.when || "때 모름"}</time>
                <p>
                  {e.who && <b>{e.who} </b>}
                  {e.what}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
      {deep.issues.length > 0 && (
        <>
          <h3>쟁점</h3>
          <ol className="issues">
            {deep.issues.map((it, i) => {
              const cited = it.points
                .map((n) => points[n])
                .filter((p) => p && p.check !== "model")
                .map((p) => sourceLabel(p.source));
              return (
                <li key={i}>
                  <b>{it.title}</b>
                  {it.points.length > 0 && (
                    <span className="muted small"> · 답변 {it.points.map(numOf).join(", ")}</span>
                  )}
                  {cited.length > 0 && (
                    <span className="muted small block">{[...new Set(cited)].join(" · ")}</span>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
      {deep.plan && deep.plan.prep.length > 0 && (
        <>
          <h3>준비해 둘 자료</h3>
          <ul className="checks">
            {deep.plan.prep.map((p) => (
              <li key={p.item}>
                <b>{p.item}</b> — {p.why}
              </li>
            ))}
          </ul>
        </>
      )}
      {deep.unknowns.length > 0 && (
        <>
          <h3>더 확인할 사실</h3>
          <ul className="checks">
            {deep.unknowns.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** 첨부 자료 정리 (F-017, DEC-058). 자료는 근거(출처)가 아니고, 증거 가치·유불리를 판단하지 않는다 */
export function MaterialsView({ result }: { result: DemoAnalysisResult }) {
  const map = result.materials;
  if (!map || map.items.length === 0) return null;
  return (
    <section className="card">
      <Eyebrow>첨부 자료 정리</Eyebrow>
      <h2>붙인 자료 {map.items.length}개</h2>
      <ol className="materials">
        {map.items.map((m, i) => {
          const tips = MATERIAL_TIPS[m.kind];
          return (
            <li key={i}>
              <b>
                자료 {i + 1} · {m.kind}
              </b>
              <p>{m.summary}</p>
              {m.points.length > 0 && (
                <span className="muted small">
                  답변 {m.points.map(numOf).join(", ")}에서 사실관계로 참고했어요
                </span>
              )}
              {tips && (
                <details>
                  <summary>보관할 때 챙길 것</summary>
                  <ul>
                    {tips.keep.map((k) => (
                      <li key={k}>{k}</li>
                    ))}
                  </ul>
                  {tips.useIn.length > 0 && (
                    <p className="muted small">함께 낼 수 있는 자리: {tips.useIn.join(", ")}</p>
                  )}
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 쪽별 예시(DEC-059): 같은 사건을 원고·피고 등 쪽마다 본다. 고르면 그 쪽의 답변·문서 안내로 바뀐다 */
export function SidePicker({
  sides,
  active,
  onPick,
}: {
  sides: ExampleSide[];
  active: number;
  onPick: (i: number) => void;
}) {
  return (
    <div className="seg" role="tablist" aria-label="어느 쪽에서 볼까요">
      {sides.map((s, i) => (
        <button
          key={s.key}
          role="tab"
          aria-selected={active === i}
          className={active === i ? "on" : ""}
          onClick={() => onPick(i)}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

/** 예시의 문서 작성 절차·초안 (DEC-059). 저장된 글을 보여 주기만 한다 */
export function GuideView({ guide }: { guide: ExampleGuide }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card">
      <Eyebrow>문서 작성 안내</Eyebrow>
      <h2>할 일 순서</h2>
      <ol className="flow">
        {guide.procedure.map((s) => (
          <li key={s.title}>
            <time>{s.owner === "self" ? "혼자 가능" : "전문가 권장"}</time>
            <p>
              <b>{s.title}</b> {s.detail}
            </p>
          </li>
        ))}
      </ol>
      <h3>{guide.document.name}</h3>
      <p className="muted small">{guide.document.basis}</p>
      <button className="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? "초안 접기" : "초안 펼쳐 보기"}
      </button>
      {open && (
        <div className="paper">
          {guide.document.sections.map((sec) => (
            <div key={sec.heading}>
              <h4>{sec.heading}</h4>
              {sec.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          ))}
        </div>
      )}
      {guide.checklist.length > 0 && (
        <>
          <h3>챙길 것</h3>
          <ul className="checks">
            {guide.checklist.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
