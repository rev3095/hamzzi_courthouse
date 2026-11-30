"use client";
// 리뉴얼 화면(베타) 헤더: 로고와 화면 방식 고르기만 둔다. 주 메뉴·탭바·안내 챗봇은 리뉴얼에서 뺀다.
// 리뉴얼 화면 설계는 별도 세션에서 사용자 피드백을 받아 채운다 — 지금은 뼈대.
import Link from "next/link";
import { HamzziFace } from "../HamzziJudge";
import { UxPicker } from "../ux/UxPicker";

export function RenewalHeader() {
  return (
    <header className="border-line bg-bg/95 sticky top-0 z-40 border-b backdrop-blur">
      <div className="mx-auto flex h-[60px] max-w-[880px] items-center justify-between gap-2 px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="햄찌법원 홈">
          <HamzziFace size={32} />
          <span className="font-display text-ink text-[20px] font-black whitespace-nowrap">
            햄찌법원
          </span>
        </Link>
        <UxPicker />
      </div>
    </header>
  );
}
