import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // 법제처 API 래퍼(DEC-009). Node 전용 모듈(fetch 재시도·캐시)이라 번들링하지 않고 서버에서 require한다.
  serverExternalPackages: ["korean-law-mcp"],
  // 공개 전 점검(2026-12-03): 기본 보안 헤더. 다른 사이트가 화면을 틀 안에 넣지 못하게 하고(관리자·삭제 버튼 클릭재킹),
  // 파일 종류 추측·주소 전체 전달·쓰지 않는 기기 권한을 막는다. 스크립트 CSP는 인라인 부팅 스크립트 때문에 따로 정한다.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
        ],
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
