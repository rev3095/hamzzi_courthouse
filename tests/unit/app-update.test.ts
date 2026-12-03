// 앱 업데이트 안내 규칙 (docs/08 3.4) — mobile/src/update.ts의 순수 함수
import { describe, expect, it } from "vitest";
import status from "@/public/app-status.json";
import appVersion from "@/mobile/app-version.json";
import { updateState } from "@/mobile/src/update";

const s = { latestVersionCode: 5, latestVersionName: "1.3.0", minVersionCode: 3 };

describe("앱 업데이트 안내", () => {
  it("min보다 낮으면 업데이트 필요", () => {
    expect(updateState(2, s)).toEqual({ kind: "required", versionName: "1.3.0" });
  });
  it("min 이상 latest 미만이면 새 버전 알림", () => {
    expect(updateState(4, s)).toEqual({ kind: "available", versionName: "1.3.0" });
  });
  it("최신이면 안내 없음", () => {
    expect(updateState(5, s)).toBeNull();
  });
  it("형식이 틀리면 안내 없음(앱을 멈추지 않는다)", () => {
    expect(updateState(1, null)).toBeNull();
    expect(updateState(1, { minVersionCode: "9" })).toBeNull();
  });
  it("웹이 내보내는 상태 파일이 지금 앱 버전보다 앞서지 않는다(min ≤ 현재 ≤ latest)", () => {
    expect(status.minVersionCode).toBeLessThanOrEqual(status.latestVersionCode);
    expect(appVersion.versionCode).toBeGreaterThanOrEqual(status.minVersionCode);
    expect(updateState(appVersion.versionCode, status)).toBeNull();
  });
});
