// 기기 기능 (DEC-049): Android 뒤로 가기 키, 키보드. 브라우저 미리보기에서는 아무 일도 하지 않는다.
// - 뒤로 가기: 열린 창(Sheet) 닫기 → 이전 화면 → 홈에서는 두 번 눌러 앱 닫기
// - 키보드: 열려 있는 동안 html에 kb-open을 붙여 아래 탭을 숨기고, 입력칸이 가려지지 않게 화면을 옮긴다
import { Capacitor } from "@capacitor/core";

export const isNative = () => Capacitor.isNativePlatform();

// ── 열린 창 목록 (위에 열린 것부터 닫는다) ───────────────────────
const closers: (() => void)[] = [];

/** 창이 열릴 때 등록하고, 닫힐 때 돌려받은 함수로 지운다 */
export function pushCloser(close: () => void): () => void {
  closers.push(close);
  return () => {
    const i = closers.lastIndexOf(close);
    if (i >= 0) closers.splice(i, 1);
  };
}

/** 열린 창이 있으면 맨 위 창을 닫고 true */
export function closeTopSheet(): boolean {
  const close = closers[closers.length - 1];
  if (!close) return false;
  close();
  return true;
}

// ── 뒤로 가기 키 ─────────────────────────────────────────────
/**
 * Android 뒤로 가기 키를 연결한다. onBack이 false를 돌려주면(더 돌아갈 화면이 없음) 두 번째 누름에 앱을 닫는다.
 * 첫 누름에는 onHint로 안내를 띄운다.
 */
export async function bindBackButton(onBack: () => boolean, onHint: () => void) {
  if (!isNative()) return () => {};
  const { App } = await import("@capacitor/app");
  let armed = 0;
  const handle = await App.addListener("backButton", () => {
    if (closeTopSheet()) return;
    if (onBack()) return;
    const now = Date.now();
    if (now - armed < 2000) void App.exitApp();
    else {
      armed = now;
      onHint();
    }
  });
  return () => void handle.remove();
}

// ── 키보드 ───────────────────────────────────────────────────
export async function bindKeyboard() {
  const root = document.documentElement;
  const reveal = () => {
    const el = document.activeElement as HTMLElement | null;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) {
      // 키보드가 다 올라온 뒤 입력칸을 화면 가운데로
      setTimeout(() => el.scrollIntoView({ block: "center", behavior: "smooth" }), 120);
    }
  };
  if (!isNative()) {
    // 브라우저: 입력칸에 들어갈 때만 옮긴다
    const onFocus = () => reveal();
    window.addEventListener("focusin", onFocus);
    return () => window.removeEventListener("focusin", onFocus);
  }
  const { Keyboard } = await import("@capacitor/keyboard");
  const show = await Keyboard.addListener("keyboardWillShow", (info) => {
    root.classList.add("kb-open");
    root.style.setProperty("--kb", `${info.keyboardHeight}px`);
  });
  const shown = await Keyboard.addListener("keyboardDidShow", reveal);
  const hide = await Keyboard.addListener("keyboardWillHide", () => {
    root.classList.remove("kb-open");
    root.style.setProperty("--kb", "0px");
  });
  return () => {
    void show.remove();
    void shown.remove();
    void hide.remove();
  };
}
