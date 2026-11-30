// 화면 방식 고르기 (2026-11-30): 기본은 기존, 리뉴얼을 고르면 이 브라우저에 기억하고 <html data-ux>를 바꾼다.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { UxOnly } from "@/components/ux/UxOnly";
import { UxPicker } from "@/components/ux/UxPicker";
import { setUxMode } from "@/lib/client/ux";
import { UX_BOOT_SCRIPT, UX_KEY } from "@/lib/client/ux-boot";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete document.documentElement.dataset.ux;
});

function View() {
  return (
    <>
      <UxPicker />
      <UxOnly mode="classic">
        <p>기존 화면</p>
      </UxOnly>
      <UxOnly mode="renewal">
        <p>리뉴얼 화면</p>
      </UxOnly>
    </>
  );
}

test("기본은 기존 화면이고 기존 쪽은 data-ux-only로 감싼다", () => {
  render(<View />);
  expect(screen.getByText("기존 화면").closest("[data-ux-only='classic']")).not.toBeNull();
  expect(screen.queryByText("리뉴얼 화면")).toBeNull();
  expect(screen.getByRole("radio", { name: "기존" }).getAttribute("aria-checked")).toBe("true");
});

test("리뉴얼을 누르면 화면이 바뀌고 이 브라우저에 기억한다, 기존을 누르면 기록을 지운다", () => {
  render(<View />);
  fireEvent.click(screen.getByRole("radio", { name: /리뉴얼/ }));
  expect(screen.getByText("리뉴얼 화면")).toBeTruthy();
  expect(screen.queryByText("기존 화면")).toBeNull();
  expect(window.localStorage.getItem(UX_KEY)).toBe("renewal");
  expect(document.documentElement.dataset.ux).toBe("renewal");
  act(() => setUxMode("classic"));
  expect(screen.getByText("기존 화면")).toBeTruthy();
  expect(window.localStorage.getItem(UX_KEY)).toBeNull();
});

test("첫 그림 스크립트는 저장값이 리뉴얼일 때만 renewal을 붙인다", () => {
  new Function(UX_BOOT_SCRIPT)();
  expect(document.documentElement.dataset.ux).toBe("classic");
  window.localStorage.setItem(UX_KEY, "renewal");
  new Function(UX_BOOT_SCRIPT)();
  expect(document.documentElement.dataset.ux).toBe("renewal");
});
