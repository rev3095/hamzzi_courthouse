// 질문을 더 자세히 보내는 두 화면 (웹과 같은 규칙):
// - DeepSearch 양식 (DEC-038): 칸을 채우면 보내기 전에 빠진 내용을 규칙으로 점검한다(모델 없음) → deep: true로 분석
// - 사진·PDF·문서 붙이기: 자료 첨부(F-017, DEC-058) 또는 서류 분석(F-015, DEC-052)
//   두 동의(사진 그대로 전송·민감정보 처리) → 판독 1회 → 확인·수정 → 질문으로 보낸다.
//   사진은 화면 메모리에만 있고 기기에 저장하지 않는다. 자료는 근거가 아니고 증거 가치·유불리를 판단하지 않는다.
import { useRef, useState } from "react";
import {
  CASEFILE_LIMITS,
  MY_SIDE_LABEL,
  composeCaseText,
  type CaseReading,
  type MySide,
} from "@/lib/casefile/limits";
import { prepareAttachment, type PreparedImage } from "@/lib/client/casefile";
import {
  DEEP_FIELDS,
  DEEP_PRESET,
  EMPTY_DEEP,
  composeDeep,
  reviewDeep,
  type DeepValues,
} from "@/lib/inquiries/deep";
import type { MaterialReading } from "@/lib/materials/limits";
import type { CategoryKey } from "@/lib/procedure/categories";
import {
  READ_UNAVAILABLE,
  errorText,
  readCaseFiles,
  readMaterials,
  type ApiError,
  type Tier,
} from "./api";
import { AI_NOTICE } from "@/lib/api/respond";
import type { Ctx } from "./nav";
import { Icon } from "./ornament";
import { Eyebrow, Notice, Sheet } from "./ui";

// ── DeepSearch 양식 ──────────────────────────────────────────
export function DeepScreen({
  ctx,
  tier,
  category,
}: {
  ctx: Ctx;
  tier: Tier;
  category: CategoryKey | null;
}) {
  const [v, setV] = useState<DeepValues>(EMPTY_DEEP);
  const [warn, setWarn] = useState(false);
  const review = reviewDeep({ values: v });
  const send = () =>
    ctx.go({ name: "read", question: composeDeep(v), category, mode: "ai", tier, deep: true });

  return (
    <>
      <button className="backlink" onClick={ctx.back}>
        <Icon name="back" size={16} /> 돌아가기
      </button>
      <section className="card">
        <Eyebrow>DeepSearch · 여러 쟁점을 한 번에</Eyebrow>
        <h1 className="h">사연을 칸에 나눠 적어 주세요</h1>
        <p className="muted small">
          칸마다 나눠 적으면 쟁점별로 법령·판례를 더 넓게 찾아 사건 구조와 함께 정리해 드려요. 이름
          대신 관계(집주인, 회사 등)로 적어 주세요.
        </p>
        <button className="textbtn" onClick={() => setV({ ...DEEP_PRESET.values })}>
          예시로 채워 보기
        </button>
      </section>
      {DEEP_FIELDS.map((f) => (
        <label key={f.key} className="field">
          <span>
            {f.label}
            {f.required ? " *" : ""}
          </span>
          <small>{f.hint}</small>
          <textarea
            rows={f.rows}
            maxLength={f.max}
            placeholder={f.placeholder}
            value={v[f.key]}
            onChange={(e) => setV({ ...v, [f.key]: e.target.value })}
          />
          <i className="count">
            {v[f.key].length}/{f.max}
          </i>
        </label>
      ))}
      {review.missing.length > 0 && (
        <section className="card soft">
          <h3>이런 내용이 있으면 더 정확해요</h3>
          <ul className="checks">
            {review.missing.map((m) => (
              <li key={m.key}>{m.message}</li>
            ))}
          </ul>
        </section>
      )}
      <button
        className="primary block"
        disabled={!v.facts.trim() || !v.ask.trim()}
        onClick={() => (review.thin ? setWarn(true) : send())}
      >
        DeepSearch로 답변 받기 <Icon name="arrow" size={16} />
      </button>
      <Notice>질문 한 건으로 세요. 이름·연락처는 보내기 전에 가려요.</Notice>
      {warn && (
        <Sheet title="내용이 조금 부족해 보여요" onClose={() => setWarn(false)}>
          <p>빠진 내용을 더 적으면 쟁점을 더 정확히 찾을 수 있어요. 그래도 보낼까요?</p>
          <div className="row end">
            <button className="ghost" onClick={() => setWarn(false)}>
              더 적기
            </button>
            <button className="primary" onClick={send}>
              그대로 보내기
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}

// ── 사진·PDF·문서 붙이기 ─────────────────────────────────────
type Purpose = "materials" | "casefile";
type Stage =
  | { kind: "pick" }
  | { kind: "consent" }
  | { kind: "reading" }
  | { kind: "materials"; list: MaterialReading[] }
  | { kind: "casefile"; reading: CaseReading }
  | { kind: "error"; text: string };

const ACCEPT = "image/*,application/pdf,.pdf,.hwp,.hwpx,.docx,.pptx,.xlsx,.txt";

export function AttachScreen({
  ctx,
  tier,
  category,
  question: initial,
}: {
  ctx: Ctx;
  tier: Tier;
  category: CategoryKey | null;
  question: string;
}) {
  const live = ctx.net === "live";
  const [purpose, setPurpose] = useState<Purpose>("materials");
  const [files, setFiles] = useState<PreparedImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const [question, setQuestion] = useState(initial);
  const [stage, setStage] = useState<Stage>({ kind: "pick" });
  const [agree, setAgree] = useState({ images: false, sensitive: false });
  const [side, setSide] = useState<MySide>("unknown");
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const add = async (list: FileList | null) => {
    if (!list) return;
    setBusy(true);
    const room = CASEFILE_LIMITS.maxImages - files.length;
    const next: PreparedImage[] = [];
    let bad = 0;
    for (const f of [...list].slice(0, Math.max(0, room))) {
      const r = await prepareAttachment(f);
      if (r.ok) next.push(r.image);
      else bad++;
    }
    setSkipped(bad + Math.max(0, list.length - room));
    setFiles([...files, ...next]);
    setBusy(false);
  };

  const fail = (e: ApiError) => setStage({ kind: "error", text: errorText(e) });
  const read = async () => {
    setStage({ kind: "reading" });
    if (purpose === "materials") {
      const r = await readMaterials(files, question);
      if (!r.ok) return fail(r.error);
      if (!r.data.ai.used)
        return setStage({ kind: "error", text: READ_UNAVAILABLE[r.data.ai.reason] });
      if (r.data.materials.length === 0)
        return setStage({ kind: "error", text: READ_UNAVAILABLE.unreadable });
      setStage({ kind: "materials", list: r.data.materials });
    } else {
      const r = await readCaseFiles(files, question);
      if (!r.ok) return fail(r.error);
      if (!r.data.ai.used)
        return setStage({ kind: "error", text: READ_UNAVAILABLE[r.data.ai.reason] });
      if (!r.data.reading) return setStage({ kind: "error", text: READ_UNAVAILABLE.unreadable });
      setStage({ kind: "casefile", reading: r.data.reading });
    }
  };

  const sendMaterials = (list: MaterialReading[]) =>
    ctx.go({
      name: "read",
      question: question.trim() || "붙인 자료로 지금 상황에서 할 수 있는 일을 알려 주세요.",
      category,
      mode: "ai",
      tier,
      deep: false,
      materials: list,
      consented: true,
    });
  const sendCase = (r: CaseReading) =>
    ctx.go({
      name: "read",
      question: composeCaseText({
        docTypes: r.docTypes,
        summary: r.summary,
        claims: r.claims,
        mySide: side,
        question,
      }),
      category,
      mode: "ai",
      tier,
      deep: true,
      consented: true,
    });

  return (
    <>
      <button className="backlink" onClick={ctx.back}>
        <Icon name="back" size={16} /> 돌아가기
      </button>
      <section className="card">
        <Eyebrow>사진·PDF·문서 붙이기</Eyebrow>
        <h1 className="h">자료를 붙여 물어보기</h1>
        <div className="seg" role="tablist" aria-label="무엇을 할까요">
          <button
            role="tab"
            aria-selected={purpose === "materials"}
            className={purpose === "materials" ? "on" : ""}
            onClick={() => setPurpose("materials")}
          >
            자료 첨부
          </button>
          <button
            role="tab"
            aria-selected={purpose === "casefile"}
            className={purpose === "casefile" ? "on" : ""}
            onClick={() => setPurpose("casefile")}
          >
            서류 분석
          </button>
        </div>
        <p className="muted small">
          {purpose === "materials"
            ? "대화 캡처·계약서·영수증 같은 자료를 붙이면 내용을 정리해 질문과 함께 보내요. 자료는 사실관계를 이해하는 데만 쓰고 근거(법령·판례)로 삼지 않아요."
            : "소장·지급명령·내용증명 같은 서류를 읽어 사건 개요를 만들고, 확인한 뒤 DeepSearch로 분석해요."}
        </p>
      </section>

      {!live && (
        <p className="warn">서버에 닿아야 자료를 읽을 수 있어요. 인터넷 연결을 확인해 주세요.</p>
      )}

      <section className="card">
        <div className="row gap wrap">
          <button className="ghost" onClick={() => camera.current?.click()} disabled={busy}>
            <Icon name="spark" size={16} /> 사진 찍기
          </button>
          <button className="ghost" onClick={() => input.current?.click()} disabled={busy}>
            <Icon name="scroll" size={16} /> 파일 고르기
          </button>
        </div>
        <input
          ref={camera}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
        <p className="muted small">
          {busy
            ? "사진을 줄이는 중이에요…"
            : `${files.length}/${CASEFILE_LIMITS.maxImages}개 · 사진·PDF·한글·워드·파워포인트·엑셀·텍스트`}
          {skipped > 0 && ` · 붙이지 못한 파일 ${skipped}개`}
        </p>
        {files.length > 0 && (
          <ul className="thumbs">
            {files.map((f) => (
              <li key={f.id}>
                {f.kind === "text" ? (
                  <span className="doc">{f.name.split(".").pop()?.toUpperCase()}</span>
                ) : f.mediaType === "image/jpeg" ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={`data:image/jpeg;base64,${f.data}`} alt="" />
                ) : (
                  <span className="doc">PDF</span>
                )}
                <button
                  className="x"
                  aria-label="빼기"
                  onClick={() => setFiles(files.filter((x) => x.id !== f.id))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="field">
          <span>알고 싶은 것</span>
          <textarea
            rows={3}
            maxLength={CASEFILE_LIMITS.questionChars}
            value={question}
            placeholder="예: 이 서류를 받았는데 무엇부터 해야 하나요?"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        <button
          className="primary block"
          disabled={!live || busy || files.length === 0 || stage.kind === "reading"}
          onClick={() => setStage({ kind: "consent" })}
        >
          {stage.kind === "reading" ? "읽는 중이에요…" : "자료 읽기"}
        </button>
      </section>

      {stage.kind === "reading" && (
        <p className="muted" aria-live="polite">
          사진을 읽고 있어요. 장수가 많으면 1분쯤 걸려요.
        </p>
      )}
      {stage.kind === "error" && (
        <p role="alert" className="warn">
          {stage.text}
        </p>
      )}

      {stage.kind === "materials" && (
        <section className="card">
          <Eyebrow>읽은 자료 · 확인해 주세요</Eyebrow>
          <Notice>{AI_NOTICE}</Notice>
          <p className="muted small">
            AI가 사진에서 읽은 내용이에요. 날짜와 금액이 사진과 같은지 꼭 확인하고, 틀린 곳은 고쳐
            주세요.
          </p>
          <ol className="materials">
            {stage.list.map((m, i) => (
              <li key={i}>
                <b>
                  자료 {i + 1} · {m.kind}
                </b>
                <textarea
                  rows={3}
                  value={m.summary}
                  onChange={(e) => {
                    const list = stage.list.map((x, j) =>
                      j === i ? { ...x, summary: e.target.value } : x,
                    );
                    setStage({ kind: "materials", list });
                  }}
                />
              </li>
            ))}
          </ol>
          <p className="muted small">
            틀린 내용이 있으면 고쳐 주세요. 이름·연락처는 서버가 다시 가려요.
          </p>
          <button className="primary block" onClick={() => sendMaterials(stage.list)}>
            이 자료로 질문하기 <Icon name="arrow" size={16} />
          </button>
        </section>
      )}

      {stage.kind === "casefile" && (
        <section className="card">
          <Eyebrow>서류 개요 · 확인해 주세요</Eyebrow>
          <Notice>{AI_NOTICE}</Notice>
          <p className="muted small">
            AI가 사진에서 읽은 내용이에요. 날짜와 금액이 사진과 같은지 꼭 확인하고, 틀린 곳은 고쳐
            주세요.
          </p>
          <p className="muted small">서류 종류: {stage.reading.docTypes.join(", ") || "모름"}</p>
          <label className="field">
            <span>사건 개요</span>
            <textarea
              rows={5}
              value={stage.reading.summary}
              onChange={(e) =>
                setStage({
                  kind: "casefile",
                  reading: { ...stage.reading, summary: e.target.value },
                })
              }
            />
          </label>
          {stage.reading.claims.length > 0 && (
            <>
              <h3>서류의 요구·주장</h3>
              <ul className="checks">
                {stage.reading.claims.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          )}
          <h3>나는 어느 쪽인가요</h3>
          <div className="chips wrap">
            {(Object.keys(MY_SIDE_LABEL) as MySide[]).map((s) => (
              <button key={s} className={side === s ? "on" : ""} onClick={() => setSide(s)}>
                {MY_SIDE_LABEL[s]}
              </button>
            ))}
          </div>
          <button className="primary block" onClick={() => sendCase(stage.reading)}>
            이 개요로 DeepSearch 분석 <Icon name="arrow" size={16} />
          </button>
        </section>
      )}

      {stage.kind === "consent" && (
        <Sheet title="보내기 전에 확인해 주세요" onClose={() => setStage({ kind: "pick" })}>
          <ul className="checks">
            <li>
              자료 {files.length}개를 AI 모델 제공자(Anthropic)에게 보내 어떤 자료인지와 적힌 내용을
              읽어요. 사진과 PDF는 나와 상대방의 이름·연락처 같은 개인정보가 가려지지 않은 채 그대로
              가요.
            </li>
            <li>
              한글·워드·파워포인트·엑셀·텍스트 문서는 글만 꺼내 이름·연락처·주소 같은 개인정보를
              가린 뒤 보내요. 다만 모든 이름을 빠짐없이 가리지는 못할 수 있어요.
            </li>
            <li>
              사진·파일은 읽는 데만 쓰고 햄찌법원 서버에 저장하지 않아요. 읽은 내용은 개인정보를
              가린 정리만 질문과 함께 남겨요.
            </li>
            <li>자료가 증거로 쓸모 있는지, 사건에 어떤 영향을 줄지는 판단하지 않아요.</li>
            <li>주민등록번호나 계좌번호가 보이는 부분은 가리고 찍으면 더 안전해요.</li>
          </ul>
          <label className="check">
            <input
              type="checkbox"
              checked={agree.images}
              onChange={(e) => setAgree({ ...agree, images: e.target.checked })}
            />
            <span>
              사진과 PDF는 미리 가릴 수 없어서, 글을 읽는 AI(Anthropic)에 <b>그대로</b> 한 번 보내는
              데 동의해요. 한글·워드 같은 문서는 글만 꺼내 개인정보를 가린 뒤 보내요. 사진과 읽은
              원문은 저장하지 않아요.
            </span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={agree.sensitive}
              onChange={(e) => setAgree({ ...agree, sensitive: e.target.checked })}
            />
            <span>
              자료에 건강·범죄경력 같은 민감한 정보가 있을 수 있고, 그 정보를 정리에 쓰는 데
              동의해요.
            </span>
          </label>
          <div className="row end">
            <button className="ghost" onClick={() => setStage({ kind: "pick" })}>
              그만두기
            </button>
            <button
              className="primary"
              disabled={!agree.images || !agree.sensitive}
              onClick={() => void read()}
            >
              동의하고 읽기
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
