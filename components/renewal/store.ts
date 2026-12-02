// 리뉴얼 화면이 이 기기에만 기억하는 것 (localStorage `hz:rn:cases`): 사건별 화면 설정(민형사·자리), 문서 단계 표시,
// '정리함' 표시, 쟁점 정리 때 받은 사건 정리판과 그때의 쟁점 번호표. 사건 자료 자체는 계정(서버)에 있고 여기에는 두지 않는다.
// 사진·파일·적은 사연 원문은 넣지 않는다 (절대 규칙 4).
import type { DeepPlan } from "@/lib/ai/deep-policy";
import { SIDES, TRACKS, type Side, type StepState, type Track } from "@/lib/renewal/flow";

const KEY = "hz:rn:cases";
const MAX = 8;

export type LocalCase = {
  id: string;
  tracks: Track[];
  side: Side;
  steps: Record<string, StepState>;
  done: string[];
  plan: DeepPlan | null;
  unknowns: string[];
  /** 정리판을 받을 때의 쟁점 id (번호 순서) — 지금 쟁점과 맞는지 볼 때 쓴다 (lib/renewal/plan-fit.ts) */
  planFor?: string[];
  /** 지금 쟁점과 맞는지 확인하지 못해 정리판을 뺐다 (쟁점이 이 화면 밖에서 바뀐 경우 등) */
  planStale?: boolean;
  at: string;
};

function parse(raw: string | null): LocalCase[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter((c): c is LocalCase => {
        const x = c as Partial<LocalCase> | null;
        return (
          !!x &&
          typeof x.id === "string" &&
          Array.isArray(x.tracks) &&
          x.tracks.length > 0 &&
          x.tracks.every((t) => (TRACKS as readonly string[]).includes(t)) &&
          (SIDES as readonly string[]).includes(x.side ?? "")
        );
      })
      .map((c) => ({
        ...c,
        planFor:
          Array.isArray(c.planFor) && c.planFor.every((s) => typeof s === "string")
            ? c.planFor
            : undefined,
        planStale: c.planStale === true,
      }));
  } catch {
    return [];
  }
}

export function readCases(): LocalCase[] {
  try {
    return parse(window.localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

function write(cases: LocalCase[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(cases.slice(0, MAX)));
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 기억한다
  }
}

/** 맨 앞에 넣는다 (같은 사건은 바꿔 넣는다) */
export function rememberCase(c: LocalCase) {
  write([c, ...readCases().filter((x) => x.id !== c.id)]);
}

export function forgetCase(id: string) {
  write(readCases().filter((x) => x.id !== id));
}
