// 앱 화면 빌드 (DEC-048·049). 저장소의 순수 규칙(lib/reader·lib/procedure·lib/pii·lib/community·lib/guide)과 예시 답변을 그대로 묶는다.
// 결과(dist)는 Capacitor가 android·ios 프로젝트에 복사한다. 상대 경로(base ./)라 앱 안 파일로 열린다.
// - APP_PREVIEW=1: 그림까지 한 덩어리에 넣어 dist-preview에 만든다 → scripts/build-app-preview.mjs가 한 파일(HTML)로 합친다.
// - 개발 서버: VITE_API_BASE=/api/v1 과 APP_API_PROXY=http://localhost:3100 을 주면 로컬 서버로 온라인 기능을 확인한다.
// - APP_BUNDLE_LIST=<파일>: 앱에 실제로 묶인 저장소 파일 목록을 그 파일에 쓴다 → `pnpm app:changed`가
//   "이 커밋들이 앱 안 코드를 바꿨나(새 AAB가 필요한가)"를 판단한다(docs/08 3.4).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const repo = fileURLToPath(new URL("..", import.meta.url));
const preview = process.env.APP_PREVIEW === "1";
const proxy = process.env.APP_API_PROXY;
const bundleList = process.env.APP_BUNDLE_LIST;

/** 묶인 모듈 중 저장소 안 파일(node_modules 밖)만 저장소 기준 경로로 적는다 */
const listBundled = (out: string): Plugin => ({
  name: "hz-bundle-list",
  apply: "build",
  generateBundle() {
    const files = [...this.getModuleIds()]
      .map((id) => id.split("?")[0])
      .filter((id) => path.isAbsolute(id) && !id.includes("node_modules"))
      .map((id) => path.relative(repo, id).split(path.sep).join("/"))
      .filter((f) => !f.startsWith(".."));
    fs.writeFileSync(out, JSON.stringify([...new Set(files)].sort(), null, 1));
  },
});

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), ...(bundleList ? [listBundled(bundleList)] : [])],
  resolve: { alias: { "@": repo } },
  server: {
    port: 5190,
    fs: { allow: [repo] },
    ...(proxy && { proxy: { "/api": { target: proxy, changeOrigin: true } } }),
  },
  // 예시 답변 45건(약 500KB)이 함께 들어가 한 덩어리가 크다 — 앱 안 파일이라 내려받는 시간은 없다
  build: {
    outDir: preview ? "dist-preview" : "dist",
    emptyOutDir: true,
    target: "es2020",
    chunkSizeWarningLimit: 2400,
    ...(preview && { assetsInlineLimit: 100_000_000, cssCodeSplit: false }),
  },
});
