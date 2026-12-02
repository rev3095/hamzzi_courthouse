// 리뉴얼 화면(베타) 푸터: 서비스 고지와 정책 링크만 둔다 (기능 바로 가기 줄은 뺀다).
import Link from "next/link";

const LINKS = [
  { href: "/privacy", label: "개인정보처리방침" },
  { href: "/terms", label: "이용약관" },
  { href: "/sources", label: "출처 표기" },
  { href: "/about/developer#contact", label: "문의" },
];

export function RenewalFooter() {
  return (
    <footer className="border-line mt-auto border-t">
      <div className="text-muted mx-auto flex max-w-[880px] flex-col items-center gap-2 px-4 py-5 text-center text-[13px]">
        <p className="leading-relaxed">
          햄찌법원은 무료 법률 상담·문서 대리 작성 서비스이며 수익을 받지 않습니다. 햄찌 판사는 AI
          캐릭터입니다. AI 답변이라 빠진 자료가 있을 수 있어요.
        </p>
        <nav aria-label="정책" className="flex flex-wrap justify-center gap-x-4 gap-y-1">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="underline-offset-2 hover:underline">
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
