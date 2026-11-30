"use client";
// 리뉴얼 홈(베타, 2026-11-30): 바로 적고 바로 결과를 보는 데 집중한 한 화면. 질문창 하나만 둔다.
// 보내는 길·횟수·검사는 기존과 같다(useAsk → 결과 화면). 남길 기능과 화면 설계는 리뉴얼 세션에서 사용자 피드백대로 채운다.
import { useState } from "react";
import { isQuotaBlocked, isSignedIn } from "@/lib/client/api";
import { QuestionBox } from "../ask/QuestionBox";
import { useAsk } from "../ask/useAsk";
import { dailyLimitLine, limitCopy } from "../LimitNotice";
import { useQuota } from "../useQuota";

export function RenewalHome() {
  const [text, setText] = useState("");
  const quota = useQuota();
  const { busy, error, send, modals, showLimit } = useAsk();
  const blocked = isQuotaBlocked(quota);
  const signedIn = isSignedIn(quota);
  return (
    <main className="flex flex-1 flex-col">
      <section className="mx-auto flex w-full max-w-[760px] flex-col px-4 pt-12 pb-16 lg:pt-20">
        <h1 className="font-display text-ink text-[30px] leading-snug font-black lg:text-[38px]">
          무슨 일이 있었나요?
        </h1>
        <p className="text-muted mt-2 text-[16px] leading-relaxed">
          상황을 적으면 법령·판례를 근거로 바로 정리해 드려요.
        </p>
        <div className="mt-6">
          <QuestionBox
            label="현재 상황"
            submitLabel="바로 보기"
            value={text}
            onChange={setText}
            onSubmit={() => (blocked ? showLimit() : void send(text))}
            busy={busy}
            placeholder="무슨 일이 있었고 지금 무엇이 궁금한지 적어 주세요"
            askTools
          />
        </div>
        {error ? (
          <p role="alert" className="text-warn-text mt-3 text-sm">
            {error}
          </p>
        ) : (
          <p className="text-muted mt-3 text-[13px] leading-relaxed">
            {blocked
              ? limitCopy(signedIn).body
              : `이름·전화번호 같은 개인정보는 빼고 적어 주세요. ${dailyLimitLine(signedIn)}`}
          </p>
        )}
      </section>
      {modals}
    </main>
  );
}
