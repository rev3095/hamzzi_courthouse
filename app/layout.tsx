import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_KR, Noto_Serif_KR, Playfair_Display } from "next/font/google";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { CommandPalette } from "@/components/search/CommandPalette";
import { GuideBot } from "@/components/guide/GuideBot";
import { RenewalFooter } from "@/components/renewal/RenewalFooter";
import { RenewalHeader } from "@/components/renewal/RenewalHeader";
import { UxOnly } from "@/components/ux/UxOnly";
import { UX_BOOT_SCRIPT } from "@/lib/client/ux-boot";
import "./globals.css";

const plexKr = IBM_Plex_Sans_KR({
  variable: "--font-plex-kr",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  preload: false,
});

const serifKr = Noto_Serif_KR({
  variable: "--font-serif-kr",
  weight: ["500", "700", "900"],
  subsets: ["latin"],
  preload: false,
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  style: ["italic"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "햄찌법원",
  description: "법령·판례를 근거로 내 법률 문제를 정리해 주는 AI 법률 정보 서비스",
  icons: { apple: "/icons/icon-192.png" },
};

// 모바일 브라우저·Android 앱(TWA) 상태 표시줄 색 = --bg (app/manifest.ts와 같게)
export const viewport: Viewport = {
  themeColor: "#faf9f6",
};

// 화면 방식(기존 | 리뉴얼 베타, lib/client/ux.ts): 기능은 같고 머리·바닥·도우미만 방식별로 고른다.
// <head> 스크립트가 첫 그림 전에 <html data-ux>를 붙이므로 <html>의 속성 불일치 경고는 끈다.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ko"
      className={`${plexKr.variable} ${serifKr.variable} ${playfair.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: UX_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col font-sans">
        <UxOnly mode="classic">
          <SiteHeader />
        </UxOnly>
        <UxOnly mode="renewal">
          <RenewalHeader />
        </UxOnly>
        {children}
        <UxOnly mode="classic">
          <SiteFooter />
          <CommandPalette />
          <GuideBot />
        </UxOnly>
        <UxOnly mode="renewal">
          <RenewalFooter />
        </UxOnly>
      </body>
    </html>
  );
}
