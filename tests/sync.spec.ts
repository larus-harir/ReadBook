import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
test.skip(
  !process.env.TEST_SYNC,
  "Run against a disposable local Worker using npm run test:sync",
);
const api = "http://localhost:8787";
const btn = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
async function sync(p: Page, key?: string) {
  await btn(p, "설정").click();
  if (key) {
    await p.getByLabel("내 서버 주소").fill(api);
    await p.getByLabel("개인 연결 키").fill(key);
    await btn(p, "서재 연결").click();
  } else await btn(p, "지금 동기화").click();
  await expect(p.locator(".cloud p").first()).toHaveText("동기화 완료");
  await btn(p, "닫기").click();
}
test("두 기기 동기화, 권한 격리, 오프라인 편집, 충돌과 삭제 전파", async ({
  browser,
  page: a,
  request,
}) => {
  test.setTimeout(85000);
  const { one, two } = JSON.parse(
    fs.readFileSync(".dev.vars", "utf8").split("'")[1],
  );
  const b = await browser.newPage();
  const url = api + "/api/library";
  expect((await request.get(url)).status()).toBe(401);
  expect(
    (
      await request.get(url, { headers: { Authorization: "Bearer bad" } })
    ).status(),
  ).toBe(401);
  await a.goto("/");
  await btn(a, "책 등록").click();
  const name = "태블릿 " + Date.now();
  await a.getByLabel("책 제목").fill(name);
  await btn(a, "등록하고 필기 시작").click();
  const rect = (await a.locator(".draw").boundingBox())!;
  await a.mouse.move(rect.x + 20, rect.y + 50);
  await a.mouse.down();
  await a.mouse.move(rect.x + 70, rect.y + 95);
  await a.mouse.up();
  await a.locator("textarea").fill("오프라인 독서");
  await expect(a.locator(".saved")).toHaveText("저장됨");
  await btn(a, "뒤로").click();
  await sync(a, one);
  expect(
    (
      await request.get(url, { headers: { Authorization: "Bearer " + two } })
    ).status(),
  ).toBe(204);
  expect(
    (
      await request.put(url, {
        headers: { Authorization: "Bearer " + one, "If-Match": '"0"' },
        data: "H4sI",
      })
    ).status(),
  ).toBe(409);
  await b.goto("/");
  await sync(b, one);
  const book = (p: Page) => p.locator(".book").filter({ hasText: name });
  await book(b).click();
  await expect(b.locator("textarea")).toHaveValue("오프라인 독서");
  expect(
    await b
      .locator(".sheet canvas")
      .first()
      .evaluate((c: HTMLCanvasElement) =>
        c
          .getContext("2d")!
          .getImageData(0, 0, c.width, c.height)
          .data.some((v) => v > 0),
      ),
  ).toBeTruthy();
  await a.context().setOffline(true);
  await book(a).click();
  await a.locator("textarea").fill("태블릿 편집");
  await expect(a.locator(".saved")).toHaveText("저장됨");
  await b.locator("textarea").fill("PC 교정");
  await btn(b, "정리 완료로 표시").click();
  await expect(b.locator(".saved")).toHaveText("저장됨");
  await btn(b, "뒤로").click();
  await sync(b);
  await a.context().setOffline(false);
  await btn(a, "뒤로").click();
  await btn(a, "독서 기록").click();
  await expect(a.locator(".records")).toContainText("충돌 사본", {
    timeout: 10000,
  });
  await expect(a.locator(".records")).toContainText("PC 교정");
  await a.locator(".records button").filter({ hasText: "충돌 사본" }).click();
  await expect(a.locator("textarea")).toHaveValue("태블릿 편집");
  await btn(a, "뒤로").click();
  await sync(a);
  await btn(b, "설정").click();
  await btn(b, "지금 동기화").click();
  await btn(b, "닫기").click();
  await btn(b, "독서 기록").click();
  await expect(b.locator(".records")).toContainText("충돌 사본");
  await btn(b, "나의 서재").click();
  await btn(b, name + " 정보 수정").click();
  b.once("dialog", (d) => d.accept());
  await btn(b, "책 삭제").click();
  await expect(book(b)).toHaveCount(0);
  await sync(b);
  await sync(a);
  await btn(a, "나의 서재").click();
  await expect(book(a)).toHaveCount(0);
  await b.close();
});
