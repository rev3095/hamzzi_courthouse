"use client";
// 화면 방식 선택 (2026-11-30 사용자 결정): 같은 서비스를 '기존' 화면과 '리뉴얼'(베타) 화면 중 하나로 본다.
// 기능·서버 규칙은 같고 화면 틀(UI·UX)만 바뀐다. 기본값은 기존. 이 브라우저에만 localStorage로 기억한다.
// 첫 그림 전에 app/layout.tsx의 인라인 스크립트(UX_BOOT_SCRIPT)가 <html data-ux>를 붙여,
// 리뉴얼을 고른 사람에게 기존 화면이 잠깐 보이지 않게 한다(app/globals.css의 [data-ux-only]).
import { useSyncExternalStore } from "react";
import { UX_KEY } from "./ux-boot";

export type UxMode = "classic" | "renewal";
const EVENT = "hz:ux";

export const UX_LABEL: Record<UxMode, string> = { classic: "기존", renewal: "리뉴얼" };

function read(): UxMode {
  try {
    return window.localStorage.getItem(UX_KEY) === "renewal" ? "renewal" : "classic";
  } catch {
    return "classic";
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => e.key === UX_KEY && onChange();
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** 지금 화면 방식. 서버 렌더·하이드레이션은 기존으로 맞춘다 */
export function useUxMode(): UxMode {
  return useSyncExternalStore(subscribe, read, () => "classic");
}

export function setUxMode(mode: UxMode) {
  try {
    if (mode === "classic") window.localStorage.removeItem(UX_KEY);
    else window.localStorage.setItem(UX_KEY, mode);
  } catch {
    // 저장소를 못 쓰면 이번 화면에서만 바뀐다
  }
  document.documentElement.dataset.ux = mode;
  window.dispatchEvent(new Event(EVENT));
}
