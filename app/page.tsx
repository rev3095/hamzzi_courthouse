// S-01 홈 (Figma 03 "D+ / S-01 홈 · 기본", 02 와이어프레임). 히어로 · 질문창 · 가이드 토글(카테고리 버튼 DEC-028 · 예시 답변 피드) · 약속 배너.
// D+의 CORE 기능 소개·범위 밖 메뉴·칩은 숨긴다 (docs/07 결정 2·3). 부제에서 '기간·비용'은 뺐다 (데모 범위).
import { HamzziJudge } from "@/components/HamzziJudge";
import { HomeAsk } from "@/components/home/HomeAsk";
import { PromiseBanner } from "@/components/PromiseBanner";
import { RenewalHome } from "@/components/renewal/RenewalHome";
import { UxOnly } from "@/components/ux/UxOnly";
import { UxPicker } from "@/components/ux/UxPicker";
import { demoExamples } from "@/lib/demo/policy";

export default function Home() {
  const examples = demoExamples().map(({ id, question, area, href }) => ({
    id,
    question,
    area,
    href,
  }));
  // 화면 방식(기존 | 리뉴얼 베타): 기존 홈은 그대로 두고 맨 위에 고르기를 더한다. 리뉴얼은 components/renewal
  return (
    <>
      <UxOnly mode="classic">
        <ClassicHome examples={examples} />
      </UxOnly>
      <UxOnly mode="renewal">
        <RenewalHome />
      </UxOnly>
    </>
  );
}

function ClassicHome({ examples }: { examples: Parameters<typeof HomeAsk>[0]["examples"] }) {
  return (
    <main className="flex flex-1 flex-col">
      <section className="relative mx-auto flex w-full max-w-[1120px] flex-col items-center px-4 pt-10 pb-16 text-center lg:pt-14">
        <UxPicker className="mb-6" />
        <div className="border-ink text-ink relative mb-1 rounded-[18px] border bg-white px-4 py-3 text-[15px] font-semibold">
          무슨 일이 있었나요? 편하게 말해 주세요!
          <span
            aria-hidden="true"
            className="border-ink absolute -bottom-[8px] left-1/2 size-[15px] -translate-x-1/2 rotate-45 border-r border-b bg-white"
          />
        </div>
        <div className="mt-3 flex flex-col items-center">
          <HamzziJudge size={230} />
          <div aria-hidden="true" className="border-line bg-line h-2.5 w-[236px] border" />
        </div>
        <p className="border-gold-line text-gold mt-6 rounded-full border bg-white px-3.5 py-1.5 text-[11px] font-semibold tracking-[0.08em]">
          OPEN LEGAL ARCHIVE · AI 법률 길잡이
        </p>
        <h1 className="font-display text-ink mt-3.5 text-[56px] leading-tight font-black lg:text-[72px]">
          햄찌법원
        </h1>
        <p className="font-accent text-gold mt-1 text-xl font-semibold italic">Hamzzi Court</p>
        <span aria-hidden="true" className="bg-gold mt-5 h-[3px] w-16" />
        <p className="font-display text-muted mt-5 max-w-[560px] text-lg leading-relaxed font-medium">
          지금 상황을 적거나 받은 자료를 올려 주세요.
          <br />
          햄찌 판사가 법령과 판례를 근거로 양쪽 입장과 대응을 정리해 드려요.
        </p>
        <div className="mt-9 flex w-full flex-col items-center">
          <HomeAsk examples={examples} />
        </div>
      </section>
      <PromiseBanner />
    </main>
  );
}
