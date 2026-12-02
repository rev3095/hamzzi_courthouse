// 앱 업데이트 안내 (docs/08 3.4). 웹이 배포하는 /app-status.json을 읽어 이 앱의 versionCode와 비교한다.
// - min보다 낮으면 "업데이트가 필요해요": 서버 API가 바뀌어 이 앱의 온라인 기능이 맞지 않을 수 있다.
// - latest보다 낮으면 "새 버전이 있어요": 쓰는 데 문제는 없다.
// 읽지 못하면(오프라인·형식 오류) 아무것도 보이지 않는다 — 안내 때문에 앱이 멈추지 않게.
import { WEB_URL } from "@/lib/reader/source";
import appVersion from "../app-version.json";

export type AppStatus = {
  latestVersionCode: number;
  latestVersionName: string;
  minVersionCode: number;
};
export type UpdateState = { kind: "required" | "available"; versionName: string } | null;

/** Play 스토어의 이 앱 쪽 (패키지 이름은 capacitor.config.ts appId) */
export const STORE_URL =
  "https://play.google.com/store/apps/details?id=app.vercel.hamzzi_courthouse.twa";

const isStatus = (v: unknown): v is AppStatus => {
  const s = v as Partial<AppStatus> | null;
  return (
    !!s &&
    Number.isInteger(s.latestVersionCode) &&
    Number.isInteger(s.minVersionCode) &&
    typeof s.latestVersionName === "string"
  );
};

/** 순수 규칙: 이 앱 버전과 서버가 알려 준 상태로 안내를 정한다 */
export function updateState(current: number, status: unknown): UpdateState {
  if (!isStatus(status)) return null;
  if (current < status.minVersionCode)
    return { kind: "required", versionName: status.latestVersionName };
  if (current < status.latestVersionCode)
    return { kind: "available", versionName: status.latestVersionName };
  return null;
}

export async function checkUpdate(): Promise<UpdateState> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${WEB_URL}/app-status.json`, {
      cache: "no-store",
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    return updateState(appVersion.versionCode, await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
