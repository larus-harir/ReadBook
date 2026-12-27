import { test, expect, type Page } from "@playwright/test";
import { splitLines, selectedInk, includesReading } from "../src/lines";
import type { Stroke } from "../src/data";
const btn = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const click = (page: Page, name: string) => btn(page, name).click();
const stroke = (
  x: number,
  y: number,
  w: number,
  h: number,
  start = 100,
): Stroke => ({
  points: [
    { x, y, p: 0.6, time: start },
    { x: x + w, y: y + h, p: 0.7, time: start + 20 },
  ],
  width: 2,
  color: "#242d38",
  marker: false,
});
const input = [
  stroke(80, 142, 12, 26),
  stroke(80, 100, 10, 24),
  stroke(96, 101, 0, 25, 140),
  { ...stroke(50, 120, 150, 0), marker: true },
  stroke(60, 131, 168, 1),
];
test("줄 재배치, 필압 원본 유지, 시간 보정, 문단과 선택 경계", () => {
  const before = structuredClone(input);
  const { lines, skipped } = splitLines(selectedInk(input));
  expect(skipped).toBe(1);
  expect(lines.map((x) => x.ink.length)).toEqual([2, 1]);
  expect(lines[0].ink[1].points[1].time).toBe(60);
  expect(lines[0].ink[1].points[1].x).toBeLessThan(lines[0].width);
  expect(lines[1].paragraph).toBe(false);
  expect(
    splitLines([stroke(0, 10, 5, 20), stroke(20, 115, 4, 22)]).lines[1]
      .paragraph,
  ).toBe(true);
  const cropped = selectedInk([stroke(0, 10, 120, 0)], {
    x: 30,
    y: 8,
    w: 60,
    h: 6,
  })[0];
  expect(cropped.points.map((p) => p.x)).toEqual([30, 90]);
  expect(cropped.points.map((p) => p.time)).toEqual([105, 115]);
  expect(input).toEqual(before);
  expect(includesReading("니체\n다시 읽기", "니체 다시 읽기")).toBe(true);
});
async function setup(p: Page) {
  await p.addInitScript(() => {
    const w = window as any;
    w.calls = [];
    w.Tablet = {
      postMessage: (s: string) => {
        const m = JSON.parse(s);
        if (m.type === "bounds") {
          w.sheet = m.sheet;
          return;
        }
        w.calls.push(m);
        if (m.type === "recognize")
          w.inkResult(m.id, m.before ? ["다시 읽기"] : ["니채", "니체"]);
        if (m.type === "relayStatus") w.relayResult(m.id, { host: "" });
        if (m.type === "relayConfig")
          w.relayResult(m.id, { host: "https://test.example.workers.dev" });
        if (m.type === "transcribe")
          w.relayResult(
            m.id,
            w.failure
              ? { error: w.failure }
              : {
                  text: "니체\n[판독 불가]",
                  input: 456,
                  output: 12,
                  remaining: 9,
                },
          );
      },
    };
  });
  await p.goto("/");
  await click(p, "책 등록");
  await p.getByLabel("책 제목").fill("보내면 안 되는 책 제목");
  await click(p, "등록하고 필기 시작");
  await p.waitForFunction(() => !!(window as any).sheet);
  await p.evaluate((ink) => {
    const w = window as any;
    ink.forEach((s, i) =>
      w.receiveInk({ ...s, id: i + 1, page: w.sheet.page }),
    );
  }, input);
  await click(p, "텍스트 변환");
}
test.use({ viewport: { width: 800, height: 1100 }, hasTouch: true });
test("기본 변환의 앞줄 문맥과 후보 변경, 중복 및 앱 재실행", async ({
  page: p,
}) => {
  await setup(p);
  await click(p, "전체 필기 인식");
  await expect(p.getByLabel("변환 결과", { exact: true })).toHaveValue(
    "니채\n다시 읽기",
  );
  expect(
    await p.evaluate(() =>
      (window as any).calls
        .filter((m: any) => m.type === "recognize")
        .map((m: any) => m.before),
    ),
  ).toEqual(["", "니채 "]);
  await p.getByText("1줄 다른 후보").click();
  await click(p, "니체");
  await click(p, "옮긴 글에 저장");
  await expect(p.getByLabel("옮긴 글", { exact: true })).toHaveValue(
    "니체\n다시 읽기",
  );
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await p.reload();
  await click(p, "이어서 기록하기");
  await click(p, "텍스트 변환");
  await expect(p.locator("textarea")).toHaveValue("니체\n다시 읽기");
  await p.locator("textarea").fill("니채\n다시 읽기");
  await click(p, "전체 필기 인식");
  await expect(p.getByText("이미 옮긴 글에 있는 내용입니다.")).toBeVisible();
});
test("외부 전송은 명시적 동의 후에만, AI 교정·추가·재변환·오프라인", async ({
  page: p,
  context,
}) => {
  await setup(p);
  await p.locator("textarea").fill("먼저 정리한 내용");
  await click(p, "AI 정밀 변환");
  const preview = btn(p, "전체 필기 전송 전 확인");
  await expect(preview).toBeDisabled();
  await click(p, "연결 설정");
  await context.setOffline(true);
  await expect(preview).toBeDisabled();
  await context.setOffline(false);
  await preview.click();
  await expect(p.getByAltText("전체 필기 원본")).toBeVisible();
  const transmitted = () =>
    p.evaluate(() =>
      (window as any).calls.filter((m: any) => m.type === "transcribe"),
    );
  expect(await transmitted()).toHaveLength(0);
  await click(p, "기본 변환 결과도 포함");
  await expect(p.locator(".hint")).toContainText("니채");
  await click(p, "동의하고 전송");
  const [m] = await transmitted();
  expect(m.image).toMatch(/^data:image\/png;base64,/);
  expect(m.hint).toBe("니채\n다시 읽기");
  expect(Object.keys(m).sort()).toEqual([
    "hint",
    "host",
    "id",
    "image",
    "type",
  ]);
  await expect(p.locator("aside>textarea")).toHaveValue("먼저 정리한 내용");
  await expect(p.locator(".unclear")).toBeVisible();
  await p.getByLabel("변환 결과", { exact: true }).fill("니체\n다시 읽기");
  await click(p, "끝에 추가");
  await expect(p.locator("textarea")).toHaveValue(
    "먼저 정리한 내용\n니체\n다시 읽기",
  );
  await preview.click();
  await click(p, "동의하고 전송");
  expect((await transmitted())[1].hint).toBe("");
  await p.getByLabel("변환 결과", { exact: true }).fill("니체\n다시 읽기");
  await expect(btn(p, "끝에 추가")).toBeDisabled();
  await click(p, "닫기");
  await preview.click();
  await p.evaluate(() => {
    (window as any).failure = 429;
  });
  await click(p, "동의하고 전송");
  await expect(p.locator("dialog [role=status]")).toContainText("한도");
  await click(p, "닫기");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await p.reload();
  await click(p, "이어서 기록하기");
  await click(p, "텍스트 변환");
  await expect(p.locator("textarea")).toHaveValue(
    "먼저 정리한 내용\n니체\n다시 읽기",
  );
});

test("선택 영역만 이미지로 보내고 전체 교체 취소 시 기존 글 보존", async ({
  page: p,
}) => {
  await setup(p);
  await p.locator("textarea").fill("편집본");
  await click(p, "패널 닫기");
  await click(p, "펜 전용");
  await click(p, "영역 선택");
  const r = (await p.locator(".draw").boundingBox())!;
  const pos = (x: number, y: number) =>
    [r.x + (x * r.width) / 900, r.y + (y * r.width) / 900] as const;
  await p.mouse.move(...pos(70, 95));
  await p.mouse.down();
  await p.mouse.move(...pos(110, 128), { steps: 4 });
  await p.mouse.up();
  await expect(p.locator(".selectionActions")).toBeVisible();
  await click(p, "텍스트 변환");
  await click(p, "AI 정밀 변환");
  await click(p, "연결 설정");
  await click(p, "선택 영역 전송 전 확인");
  const src = p.getByAltText("선택 영역 원본");
  await expect(src).toBeVisible();
  expect(
    await src.evaluate((el: HTMLImageElement) => [
      el.naturalWidth,
      el.naturalHeight,
    ]),
  ).toEqual([110, 150]);
  await click(p, "원본 확대");
  await expect(btn(p, "원본 확대")).toHaveAttribute("aria-pressed", "true");
  await click(p, "동의하고 전송");
  p.once("dialog", (d) => d.dismiss());
  await click(p, "전체 교체");
  await expect(p.locator("aside>textarea")).toHaveValue("편집본");
  await click(p, "닫기");
  await expect(p.locator("textarea")).toHaveValue("편집본");
});
