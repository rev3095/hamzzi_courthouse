// 앱의 사건 진행 (F-016, DEC-053) 서버 호출. 웹 lib/client/matters.ts와 같은 /api/v1/matters 경로를 부른다.
// - 로그인 전용·본인 사건만은 서버가 맡는다(비로그인 401). 하루 AI 횟수·금액 상한·인용 검증도 서버 규칙 그대로다.
// - 사건 자료는 서버(계정별)에만 두고 기기 저장소에 남기지 않는다. 사진·파일은 화면 메모리에만 있다.
// - AI 호출은 재시도하지 않는다(이중 과금 방지). 대기 시간은 서버 maxDuration에 맞춘다.
import { attachmentBody, type PreparedImage } from "@/lib/client/casefile";
import {
  aiSkipText,
  matterErrorText,
  type CompanyResult,
  type IssuesResult,
  type LoadedMatter,
  type MatterReadResult,
  type SummaryResult,
} from "@/lib/client/matters";
import type { MatterData, MatterSummary } from "@/lib/matters/model";
import { call, errorText, post, type ApiError } from "./api";

export type { CompanyResult, IssuesResult, LoadedMatter, MatterReadResult, SummaryResult };
export { aiSkipText };

/** 서버 maxDuration(초)에 몇 초 여유를 둔 기다림 */
const WAIT = {
  read: 125_000,
  issues: 125_000,
  company: 155_000,
  summarize: 45_000,
} as const;

export const listMatters = () => call<{ items: MatterSummary[] }>("/matters");
export const getMatter = (id: string) => call<LoadedMatter>(`/matters/${encodeURIComponent(id)}`);
export const createMatter = (title: string, data?: MatterData) =>
  post<LoadedMatter>("/matters", { title, ...(data && { data }) });
export const saveMatter = (id: string, patch: { title?: string; data?: MatterData }) =>
  call<{ id: string; updatedAt: string }>(`/matters/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
export const deleteMatter = (id: string) =>
  call<{ deleted: true }>(`/matters/${encodeURIComponent(id)}`, { method: "DELETE" });

/** 화면에서 사진 전송·민감정보 처리 두 항목을 모두 동의한 뒤에만 부른다 */
export const readMatterDocs = async (items: PreparedImage[]) =>
  post<MatterReadResult>(
    "/matters/read",
    { ...(await attachmentBody(items)), consent: { images: true, sensitive: true } },
    WAIT.read,
  );

/** matterId: 서버가 그 사건의 당사자 이름을 직접 모아 가린다. personNames는 아직 저장 전인 이름을 더할 뿐이다 */
export const organizeIssues = (matterId: string, text: string, personNames: string[]) =>
  post<IssuesResult>(
    "/matters/issues",
    { matterId, text, personNames, consent: true },
    WAIT.issues,
  );

export const researchCompany = (input: {
  matterId: string;
  name: string;
  /** 사용자가 "회사·기관 이름"이라고 확인함 — 표지 없는 이름은 이것 없이 서버가 거절한다 */
  isBusiness: boolean;
  urls: string[];
  pasted: string;
  personNames: string[];
  consent?: boolean;
}) => post<CompanyResult>("/matters/company", input, WAIT.company);

export const summarizeText = (
  matterId: string,
  text: string,
  personNames: string[],
  consent = false,
) =>
  post<SummaryResult>(
    "/matters/summarize",
    { matterId, text, personNames, ...(consent && { consent: true }) },
    WAIT.summarize,
  );

/** 오류를 화면 문장으로. 연결 실패는 앱 공통 문장, 그 밖은 사건 진행 문장 */
export function matterError(e: ApiError): string {
  if (e.code === "NETWORK") return errorText(e);
  return matterErrorText(e.code, e.details?.reason);
}
