// 리뉴얼 화면(베타, 2026-12-03 사용자 결정)의 순수 규칙 — 처음 고르는 두 가지(민사·형사, 원고·피고)와
// 그에 따라 정해지는 진행 순서·문서 단계. 모델을 부르지 않는다. 화면(components/renewal)과 테스트가 함께 쓴다.
// 승패·유불리 같은 판정 항목은 두지 않는다 (절대 규칙 2).
import type { DocumentKind } from "@/lib/procedure/steps";
import type { MySide } from "@/lib/matters/model";

export const TRACKS = ["civil", "criminal"] as const;
export type Track = (typeof TRACKS)[number];
export const TRACK_LABEL: Record<Track, string> = { civil: "민사", criminal: "형사" };
export const TRACK_HINT: Record<Track, string> = {
  civil: "돈·계약·손해를 두고 다투는 일",
  criminal: "고소·신고처럼 처벌을 구하는 일",
};

export const SIDES = ["plaintiff", "defendant"] as const;
export type Side = (typeof SIDES)[number];

export type Setup = { tracks: Track[]; side: Side | null };
export const EMPTY_SETUP: Setup = { tracks: [], side: null };

/** 민사·형사는 하나 또는 둘 다. 순서는 언제나 민사 → 형사 */
export function toggleTrack(tracks: readonly Track[], t: Track): Track[] {
  const on = tracks.includes(t) ? tracks.filter((x) => x !== t) : [...tracks, t];
  return TRACKS.filter((x) => on.includes(x));
}

export const isReady = (s: Setup): s is { tracks: Track[]; side: Side } =>
  s.tracks.length > 0 && s.side !== null;

/** 고른 종류에 맞춘 자리 이름: 민사 원고·피고, 형사 고소인·피고소인, 둘 다면 함께 */
export function sideName(side: Side, tracks: readonly Track[]): string {
  const civil = side === "plaintiff" ? "원고" : "피고";
  const criminal = side === "plaintiff" ? "고소인" : "피고소인";
  if (tracks.length === 2) return `${civil}·${criminal}`;
  return tracks[0] === "criminal" ? criminal : civil;
}

export const SIDE_HINT: Record<Side, string> = {
  plaintiff: "내가 요구하거나 고소하려는 쪽이에요. 사실관계를 적고 문서를 작성해요.",
  defendant: "소장·고소장·내용증명을 받은 쪽이에요. 받은 문서를 올리면 읽어서 정리해요.",
};

export const trackName = (tracks: readonly Track[]) =>
  tracks.length === 2 ? "민·형사" : TRACK_LABEL[tracks[0] ?? "civil"];

/** 사건 자료(matters)의 '내 자리'로 */
export const mySideOf = (side: Side): MySide => (side === "plaintiff" ? "claimant" : "respondent");

/** 사건 이름 기본값 — 사용자가 비워 두면 자동 정리가 제목을 짓는다 */
export const matterTitleOf = (s: { tracks: Track[]; side: Side }) =>
  `${trackName(s.tracks)} · ${sideName(s.side, s.tracks)}`;

export type DocStep = {
  id: string;
  /** 불러올 공식 서식. null이면 빈 문서로 시작한다 (맞는 공식 서식이 없는 단계) */
  kind: DocumentKind | null;
  label: string;
  note: string;
  /** false면 사건 자료를 미리 넣지 않는다 (상대의 요구가 내 요구 칸에 들어가지 않게) */
  prefill?: boolean;
  /** 빈 문서의 제목 */
  blankTitle?: string;
  /** 같은 단계에서 골라 불러올 수 있는 다른 공식 서식 (kind 포함) */
  alts?: DocumentKind[];
};

/**
 * 문서 단계. 원고 쪽은 내용증명부터 시작해 고른 종류의 소장·고소장으로 넘어가고,
 * 피고 쪽은 답변 문서를 쓴다. 이미 보낸 문서가 있으면 화면에서 그 단계를 건너뛴다.
 */
export function docSteps(s: { tracks: Track[]; side: Side }): DocStep[] {
  const civil = s.tracks.includes("civil");
  const criminal = s.tracks.includes("criminal");
  if (s.side === "plaintiff") {
    return [
      {
        id: "demand-letter",
        kind: "demand-letter",
        label: "내용증명",
        note: "있었던 일과 요구를 문서로 먼저 보내요.",
      },
      ...(civil
        ? [
            {
              id: "complaint",
              kind: "complaint" as const,
              label: "민사 소장",
              note: "법원에 내는 소장이에요.",
            },
          ]
        : []),
      ...(criminal
        ? [
            {
              id: "criminal-complaint",
              kind: "criminal-complaint" as const,
              label: "형사 고소장",
              note: "경찰에 내는 고소장이에요. 사건에 맞는 양식을 골라 불러와요.",
              alts: [
                "criminal-complaint",
                "defamation-complaint",
                "trade-fraud-complaint",
                "obscenity-complaint",
              ] satisfies DocumentKind[],
            },
          ]
        : []),
    ];
  }
  return [
    ...(civil
      ? [
          {
            id: "answer",
            kind: "answer" as const,
            label: "답변서",
            note: "소장을 받았을 때 법원에 내는 답변서예요.",
          },
          {
            id: "order-objection",
            kind: "order-objection" as const,
            label: "지급명령 이의신청서",
            note: "지급명령을 받았을 때만 써요.",
          },
          {
            id: "decision-objection",
            kind: "decision-objection" as const,
            label: "이행권고결정 이의신청서",
            note: "이행권고결정을 받았을 때만 써요.",
          },
        ]
      : []),
    ...(criminal
      ? [
          {
            id: "opinion",
            kind: null,
            label: "의견서 (빈 문서)",
            note: "정해진 공식 서식이 없어 빈 문서에서 직접 써요.",
            blankTitle: "의견서",
          },
        ]
      : []),
    {
      id: "reply-letter",
      kind: "demand-letter",
      label: "내용증명 회신",
      note: "받은 내용증명에 문서로 답할 때 써요. 서식만 불러오니 내용은 직접 고쳐 써요.",
      prefill: false,
    },
  ];
}

export type StepState = "todo" | "done" | "skipped";
/** 지금 쓸 차례인 단계: 건너뛰었거나 끝낸 단계 다음의 첫 단계 */
export function currentStep(steps: readonly DocStep[], state: Record<string, StepState>): string {
  return steps.find((x) => (state[x.id] ?? "todo") === "todo")?.id ?? steps.at(-1)?.id ?? "";
}

/** 증거 종류 (증거를 붙일 때 작은 창에서 고른다). 자유 문구는 설명 칸에만 받는다 */
export const EVIDENCE_KINDS = [
  "계약서·약정서",
  "메신저·문자 대화",
  "이체·거래 내역",
  "사진·영상 캡처",
  "녹음 녹취록",
  "진단서·견적서",
  "받은 문서(내용증명·소장 등)",
  "그 밖",
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];
export const EVIDENCE_NOTE_CHARS = 80;

/** 증거 목록 글의 첫 줄 — 서버가 이 줄 앞까지만(직접 적은 사연) 남용 검사를 건다 */
export const EVIDENCE_LIST_HEAD = "아래는 함께 붙인 증거 자료의 목록입니다(붙인 순서).";

/** 증거 목록을 판독에 함께 보내는 글로 (파일 이름은 보내지 않는다 — 사람 이름이 들어 있을 수 있다) */
export function evidenceListText(items: readonly { kind: string; note: string }[]): string {
  if (items.length === 0) return "";
  return [
    EVIDENCE_LIST_HEAD,
    ...items.map((e, i) => `${i + 1}. ${e.kind}${e.note.trim() ? ` — ${e.note.trim()}` : ""}`),
  ].join("\n");
}
