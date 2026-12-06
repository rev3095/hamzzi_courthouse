// 앱 화면 이동 (DEC-049). 화면 상태는 메모리에만 둔다 — 질문을 주소(URL)나 기기 저장소에 남기지 않는다.
// 이동 기록도 메모리 스택이고, Android 뒤로 가기 키와 화면의 '돌아가기'가 같은 스택을 쓴다(App.tsx).
import type { DocumentKind } from "@/lib/procedure/steps";
import type { CategoryKey } from "@/lib/procedure/categories";
import type { MaterialReading } from "@/lib/materials/limits";
import type { CaseRef, Tier } from "./api";

export type AboutPage = "intro" | "features" | "roadmap" | "developer";

export type Screen =
  | { name: "home" }
  | {
      name: "read";
      question: string;
      category: CategoryKey | null;
      mode: "ai" | "rule";
      tier: Tier;
      deep: boolean;
      /** 확인한 자료 정리 (F-017). 질문과 함께 보낸다 */
      materials?: MaterialReading[];
      /** 서류 분석(F-015)에서 온 질문 — 민감정보 동의를 이미 받았다 */
      consented?: boolean;
    }
  | { name: "deep"; tier: Tier; category: CategoryKey | null }
  | { name: "attach"; tier: Tier; category: CategoryKey | null; question: string }
  | { name: "example"; id: string; back?: Screen }
  | { name: "explore" }
  | { name: "case"; ref: CaseRef; back?: Screen }
  | { name: "guide" }
  | { name: "track"; category: CategoryKey }
  | { name: "doc"; kind: DocumentKind }
  | { name: "community" }
  | { name: "post"; id: string }
  | { name: "me" }
  | { name: "bot" }
  | { name: "about"; page: AboutPage }
  | { name: "assistants" }
  | { name: "assistant"; id: string }
  | { name: "matters" };

/** 서버 연결 상태. preview = 서버에 닿지 않아 기기 안 자료로 동작 */
export type Net = "checking" | "live" | "preview";

export type Ctx = {
  net: Net;
  /** 기기의 인터넷 연결 (바깥 링크를 열 수 있는지) */
  online: boolean;
  /** 로그인 여부 (서버 GET /me/quota 기준). 모르면 false */
  signedIn: boolean;
  /** 화면을 연다 (이동 기록에 쌓인다) */
  go: (s: Screen) => void;
  /** 이전 화면으로. 기록이 없으면 홈 */
  back: () => void;
  /** Google 로그인 시작 (앱: 바깥 브라우저 → 앱으로 돌아옴) */
  login: () => void;
};

export type TabKey = "home" | "explore" | "guide" | "community" | "me";

export function tabOf(s: Screen): TabKey {
  switch (s.name) {
    case "explore":
    case "case":
      return "explore";
    case "guide":
    case "track":
    case "doc":
      return "guide";
    case "community":
    case "post":
      return "community";
    case "me":
    case "bot":
    case "about":
    case "matters":
      return "me";
    case "example":
      return s.back ? tabOf(s.back) : "home";
    default:
      return "home";
  }
}
