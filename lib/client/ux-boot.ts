// 화면 방식 선택의 공용 값 (lib/client/ux.ts). 서버 컴포넌트(app/layout.tsx)도 읽으므로 "use client"를 붙이지 않는다.
export const UX_KEY = "hz:ux";

/** 첫 그림 전에 <html data-ux>를 붙이는 스크립트 (layout <head>). 리뉴얼만 따로 표시하고 나머지는 기존 */
export const UX_BOOT_SCRIPT = `try{document.documentElement.dataset.ux=localStorage.getItem(${JSON.stringify(
  UX_KEY,
)})==="renewal"?"renewal":"classic"}catch(e){}`;
