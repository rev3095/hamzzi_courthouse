// P6 화면 E2E (API는 가짜 — tests/e2e/mock-api.ts). 홈 → 질문 → 개인정보 확인 → 분석 → 결과 탭.
import { expect, test } from "@playwright/test";
import { AI_NOTICE } from "../../lib/api/respond";
import { demoExamples } from "../../lib/demo/policy";
import { ANON_QUESTION_LIMIT as N } from "../../lib/inquiries/policy";
import { INQ, mockApi, noResult, searchOnly } from "./mock-api";

test("홈 페이지가 열린다", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("햄찌법원");
  await expect(page.getByTestId("quota")).toHaveText(`오늘 남은 질문 ${N}/${N}`);
  await expect(page.getByText("변호사 찾기")).toHaveCount(0);
});

test("DEC-012·DEC-028 예시를 누르면 예시 답변 화면이 바로 열린다 (질문 횟수에 세지 않음, AI 고지)", async ({
  page,
}) => {
  const calls = await mockApi(page);
  const ex = demoExamples()[0];
  await page.goto("/");
  await page.getByRole("button", { name: /^가이드/ }).click();
  await page.getByRole("button", { name: /^예시 답변/ }).click();
  await page.getByRole("link", { name: `예시 답변 보기: ${ex.question}` }).click();
  await page.waitForURL(`**/examples/${ex.id}`);

  await expect(page.getByText(AI_NOTICE, { exact: true }).first()).toBeVisible();
  await expect(page.getByText(ex.question, { exact: false }).first()).toBeVisible();
  // 질문 생성·분석 API를 부르지 않는다
  expect(calls.create).toHaveLength(0);
});

test("F-007 개인정보가 보이면 가린 문장을 확인한 뒤 분석한다", async ({ page }) => {
  const calls = await mockApi(page, {
    create: () => ({
      status: 201,
      body: {
        data: {
          id: INQ,
          status: "draft",
          piiFindings: [{ type: "phone", count: 1 }],
          maskedText: "[전화번호]로 연락해도 받지 않아요. 빌려준 돈을 받을 수 있나요?",
          piiConfirmationRequired: true,
        },
      },
    }),
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "현재 상황" })
    .fill("010-1234-5678로 연락해도 받지 않아요. 빌려준 돈을 받을 수 있나요?");
  await page.getByRole("button", { name: "정리 시작" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("개인정보로 보이는 내용을 가렸어요");
  await expect(dialog).toContainText("전화번호 1");
  await expect(dialog).not.toContainText("010-1234-5678");
  await dialog.getByRole("button", { name: "이대로 분석하기" }).click();
  await page.waitForURL(`**/inquiries/${INQ}`);
  expect(calls.confirm).toBe(1);
  // 결과 화면에는 마스킹본만 보인다
  await expect(
    page.getByText("“[전화번호]로 연락해도 받지 않아요. 빌려준 돈을 받을 수 있나요?”"),
  ).toBeVisible();
});

test("F-007 AC2 민감정보는 동의해야 다시 보낸다", async ({ page }) => {
  const calls = await mockApi(page, {
    create: (b) =>
      b.sensitiveConsent
        ? {
            status: 201,
            body: {
              data: {
                id: INQ,
                status: "draft",
                piiFindings: [],
                maskedText: "질문",
                piiConfirmationRequired: false,
              },
            },
          }
        : {
            status: 409,
            body: {
              error: {
                code: "CONSENT_REQUIRED",
                message: "동의가 필요합니다.",
                details: { kind: "sensitive_info", categories: ["health"] },
                requestId: "req-2",
              },
            },
          },
  });
  await page.goto("/");
  await page.getByRole("textbox", { name: "현재 상황" }).fill("치료 중인 병 때문에 해고됐어요");
  await page.getByRole("button", { name: "정리 시작" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("건강 정보");
  await expect(dialog.getByRole("button", { name: "동의하고 계속" })).toBeDisabled();
  await dialog.getByLabel("민감정보 처리에 동의합니다 (필수)").check();
  await dialog.getByRole("button", { name: "동의하고 계속" }).click();
  await page.waitForURL(`**/inquiries/${INQ}`);
  expect(calls.create.map((c) => c.sensitiveConsent)).toEqual([undefined, true]);
});

test("DEC-010 한도를 넘는 질문은 데모 한도 안내", async ({ page }) => {
  await mockApi(page, {
    quota: { used: N, loginRequired: true },
    create: () => ({
      status: 401,
      body: {
        error: { code: "LOGIN_REQUIRED", message: "계속하려면 로그인해 주세요.", requestId: "r" },
      },
    }),
  });
  await page.goto("/");
  await expect(
    page.getByText(`데모에서는 하루에 질문을 ${N}번까지 할 수 있어요`, { exact: false }),
  ).toBeVisible();
  await page.getByRole("textbox", { name: "현재 상황" }).fill("보증금을 못 받았어요");
  await page.getByRole("button", { name: "정리 시작" }).click();
  await expect(page.getByRole("dialog")).toContainText(`질문 ${N}번을 모두 썼어요`);
  await expect(page.getByRole("button", { name: "로그인" })).toHaveCount(0);
});

test("F-006 AC2 법제처 연결 실패는 결과 없음과 구분하고 예시 질문으로 안내한다", async ({
  page,
}) => {
  await mockApi(page, {
    analyze: {
      error: {
        code: "SEARCH_UPSTREAM_FAILED",
        message: "검색 중 오류가 발생했습니다.",
        requestId: "req-9",
      },
    },
  });
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "현재 상황" })
    .fill("층간소음 때문에 너무 힘들어요. 어떻게 해야 하나요?");
  await page.getByRole("button", { name: "정리 시작" }).click();
  await page.waitForURL(`**/inquiries/${INQ}`);
  await expect(page.getByText("앗, 서고 문이 잠깐 잠겼어요")).toBeVisible();
  await expect(page.getByText("지금은 예시 질문으로 체험할 수 있어요")).toBeVisible();
  await expect(page.getByText("이번 시도는 질문 횟수에 세지 않아요")).toBeVisible();
  await expect(page.getByText("오류 번호 req-9")).toBeVisible();
  await page.getByRole("link", { name: "예시 질문 보기" }).click();
  await expect(page.locator("#examples")).toBeVisible();
  // /#examples로 오면 가이드가 예시 답변 보기로 펼쳐져 있다
  await expect(page.getByRole("button", { name: /^예시 답변/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("DEC-015 무료 모드 자유 질문은 AI 답변 없이 검색 결과만", async ({ page }) => {
  await mockApi(page, { analyze: { result: searchOnly } });
  await page.goto(`/inquiries/${INQ}`);
  await expect(page.getByText("AI 캐릭터 · AI 답변 없이 검색 결과만")).toBeVisible();
  await expect(page.getByRole("tab", { name: "법령 1" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("관련될 수 있음")).toBeVisible();
  await page.getByRole("tab", { name: "답변" }).click();
  await expect(
    page.getByRole("tabpanel", { name: "답변" }).getByText("AI 답변 없이 검색 결과만 보여 드려요"),
  ).toBeVisible();
});

test("F-003 AC2 결과 없음은 판례 부재를 단정하지 않는다", async ({ page }) => {
  await mockApi(page, { analyze: { result: noResult } });
  await page.goto(`/inquiries/${INQ}`);
  await expect(page.getByText("현재 검색 범위에서 비슷한 판례를 찾지 못했어요")).toBeVisible();
  await expect(page.getByText("판례가 없다는 뜻은 아니에요", { exact: false })).toBeVisible();
  await expect(page.getByText(AI_NOTICE, { exact: true })).toBeVisible();
});

test("F-002 이어 묻기는 앞 질문 id를 함께 보낸다", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto(`/inquiries/${INQ}`);
  await page.getByRole("textbox", { name: "이어 묻기" }).fill("차용증이 없어도 받을 수 있나요?");
  await page.getByRole("button", { name: "물어보기" }).click();
  await expect.poll(() => calls.create.length).toBe(1);
  expect(calls.create[0]).toEqual({
    text: "차용증이 없어도 받을 수 있나요?",
    parentInquiryId: INQ,
  });
});

test("접근성 예시 질문은 키보드로 고를 수 있다 (Tab·방향키·Enter, 포커스 링)", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/#examples");
  const first = page.getByRole("tab", { name: /^집·돈·계약/ });
  await first.focus();
  await page.keyboard.press("ArrowRight");
  const second = page.getByRole("tab", { name: /^일터/ });
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tabpanel").getByRole("link")).toHaveCount(4);
  await page.keyboard.press("End");
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  // 선택된 탭 하나만 Tab 순서에 있고, 다음 Tab은 첫 예시 카드
  await page.keyboard.press("Tab");
  const card = page.getByRole("tabpanel").getByRole("link").first();
  await expect(card).toBeFocused();
  expect(await card.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  await page.keyboard.press("Enter");
  await page.waitForURL("**/examples/**");
  // 예시는 질문을 만들지 않는다 (DEC-028)
  expect(calls.create).toHaveLength(0);
});

test("F-001 헤더 남은 질문은 분석 뒤와 화면을 옮긴 뒤에도 서버 값과 같다", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByTestId("quota")).toHaveText(`오늘 남은 질문 ${N}/${N}`);
  await page.getByRole("textbox", { name: "현재 상황" }).fill("보증금을 못 받았어요");
  await page.getByRole("button", { name: "정리 시작" }).click();
  await page.waitForURL(`**/inquiries/${INQ}`);
  await expect(page.getByText("햄찌 판사의 정리")).toBeVisible();
  await expect(page.getByTestId("quota")).toHaveText(`오늘 남은 질문 ${N - 1}/${N}`);
  await expect(
    page.getByText(`오늘 남은 질문 ${N - 1}/${N} · 이어 묻기도 1번으로 세요`),
  ).toBeVisible();
  await page.getByRole("link", { name: "새 질문" }).click();
  await page.waitForURL("**/");
  await expect(page.getByTestId("quota")).toHaveText(`오늘 남은 질문 ${N - 1}/${N}`);
});

test("PRD 14 도움 여부 피드백: 네 → 의견 보내기", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto(`/inquiries/${INQ}`);
  await page.getByRole("button", { name: "네", exact: true }).click();
  await expect(page.getByText("고마워요!", { exact: false })).toBeVisible();
  await page.getByRole("textbox", { name: /더 알려 주실 내용/ }).fill("예시가 쉬웠어요");
  await page.getByRole("button", { name: "의견 보내기" }).click();
  await expect.poll(() => calls.feedback.length).toBe(2);
  expect(calls.feedback).toEqual([
    { helpful: true },
    { helpful: true, comment: "예시가 쉬웠어요" },
  ]);
});

test("9.2 내 기록 지우기: 확인 후 삭제, 이 탭의 질문 문장도 지운다", async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto("/");
  await page.evaluate(() => sessionStorage.setItem("hz:q:x", "[이름] 질문"));
  await page.getByRole("link", { name: "내 기록 지우기" }).click();
  await page.getByRole("button", { name: "내 기록 지우기" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("남은 질문 수는 그대로예요");
  await dialog.getByRole("button", { name: "지우기" }).click();
  await expect(page.getByText("질문 2건과 그 결과를 지웠어요.")).toBeVisible();
  expect(calls.deleted).toBe(1);
  expect(await page.evaluate(() => sessionStorage.getItem("hz:q:x"))).toBeNull();
});

test("공개 전 점검: 모든 응답에 기본 보안 헤더가 붙는다 (틀 안에 넣기 금지·종류 추측 금지)", async ({
  request,
}) => {
  for (const path of ["/", "/admin", "/api/v1/health"]) {
    const h = (await request.get(path)).headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  }
});
