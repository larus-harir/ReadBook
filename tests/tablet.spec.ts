import { test, expect, type Page } from "@playwright/test";
import { erase } from "../src/drawing";
import type { Page as Note } from "../src/data";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const click = (p: Page, name: string) => button(p, name).click();

async function open(p: Page) {
  await p.addInitScript(() => {
    const w = window as any;
    w.messages = [];
    w.Tablet = {
      postMessage(raw: string) {
        const m = JSON.parse(raw);
        if (m.type === "bounds") {
          w.sheet = m.sheet;
          w.messages.push(m.sheet);
        }
        if (m.type === "save") {
          w.backup = m.text;
          w.savedFile(m.id, !w.cancelBackup);
        }
      },
    };
  });
  await p.goto("/");
  await expect(p.locator(".book")).toHaveCount(0);
  await click(p, "책 등록");
  await p
    .getByLabel("책 제목")
    .fill("오래 읽어 온 책에 관한 아주 길고 긴 한국어 제목을 시험하는 기록");
  await click(p, "등록하고 필기 시작");
  await p.waitForFunction(() => !!(window as any).sheet);
}
async function stored(p: Page) {
  await expect(p.locator(".saved")).toHaveText("저장됨");
  return p.evaluate(
    () =>
      new Promise<Note>((resolve) => {
        const request = indexedDB.open("reader-library");
        request.onsuccess = () => {
          const pages = request.result
            .transaction("pages")
            .objectStore("pages")
            .getAll();
          pages.onsuccess = () => {
            resolve(pages.result[0]);
            request.result.close();
          };
        };
      }),
  );
}
async function pen(p: Page, from: number[], to: number[]) {
  const r = (await p.locator(".draw").boundingBox())!;
  const c = await p.context().newCDPSession(p);
  for (const [i, [x, y]] of [from, to, to].entries())
    await c.send("Input.dispatchMouseEvent", {
      type: (["mousePressed", "mouseMoved", "mouseReleased"] as const)[i],
      button: "left",
      buttons: i === 2 ? 0 : 1,
      pointerType: "pen",
      force: 0.5,
      x: r.x + (x * r.width) / 900,
      y: r.y + (y * r.width) / 900,
    });
  await c.detach();
}
test.use({ viewport: { width: 800, height: 1100 }, hasTouch: true });
test("도구 전환 시 캔버스와 연결 유지, 연속 60획과 설정 복구", async ({
  page: p,
}) => {
  await open(p);
  await p.evaluate(() => {
    const w = window as any;
    w.canvas = document.querySelector(".draw");
    w.messages = [];
  });
  for (let i = 0; i < 5; i++)
    for (const name of ["형광펜", "지우개", "영역 선택", "펜"])
      await click(p, name);
  expect(
    await p.evaluate(() => {
      const w = window as any;
      return [
        w.canvas === document.querySelector(".draw"),
        w.messages.length,
        w.messages.includes(null),
      ];
    }),
  ).toEqual([true, 20, false]);
  await click(p, "색상 #20599b");
  await p.getByLabel("굵기").press("ArrowRight");
  await click(p, "지우개");
  await click(p, "부분 지우개");
  await p.getByLabel("지우개 크기").press("ArrowRight");
  await click(p, "펜");
  await p.evaluate(() => {
    const w = window as any;
    for (let i = 0; i < 60; i++)
      w.receiveInk({
        id: i + 1,
        page: w.sheet.page,
        marker: false,
        width: w.sheet.size,
        color: w.sheet.color,
        points: [
          { x: i * 5, y: 80, p: 0.2 },
          { x: i * 5 + 5, y: 100, p: 0.8 },
        ],
      });
  });
  expect((await stored(p)).ink).toHaveLength(60);
  await p.reload();
  await click(p, "이어서 기록하기");
  await p.waitForFunction(() => !!(window as any).sheet);
  expect(await p.evaluate(() => (window as any).sheet)).toMatchObject({
    diameter: 25,
    partial: true,
    size: 4,
    color: "#20599b",
  });
  expect((await stored(p)).ink[59].points[0].x).toBe(295);
});
test("임시 지우개 미리보기·취소·부분 삭제·되돌리기 및 재시작", async ({
  page: p,
}) => {
  await open(p);
  await pen(p, [100, 180], [500, 180]);
  await click(p, "지우개");
  await click(p, "부분 지우개");
  await click(p, "형광펜");
  async function packet(phase: string) {
    await p.evaluate((phase) => {
      const w = window as any;
      w.receiveInk({
        page: w.sheet.page,
        id: 4,
        erase: phase,
        partial: w.sheet.partial,
        diameter: w.sheet.diameter,
        points:
          phase === "cancel"
            ? []
            : [{ x: 300, y: phase === "preview" ? 120 : 250, p: 0.5 }],
      });
    }, phase);
  }
  await packet("preview");
  await packet("cancel");
  expect((await stored(p)).ink).toHaveLength(1);
  await packet("preview");
  await packet("end");
  const split = (await stored(p)).ink;
  expect(split).toHaveLength(2);
  expect(split[0].points.at(-1)!.x).toBeLessThan(290);
  expect(split[1].points[0].x).toBeGreaterThan(310);
  await expect(button(p, "형광펜")).toHaveAttribute("aria-pressed", "true");
  await click(p, "실행 취소");
  expect((await stored(p)).ink).toHaveLength(1);
  await click(p, "다시 실행");
  expect((await stored(p)).ink).toEqual(split);
  await p.reload();
  await click(p, "이어서 기록하기");
  expect((await stored(p)).ink).toEqual(split);
  await click(p, "지우개");
  await click(p, "획 지우개");
  await pen(p, [150, 60], [150, 250]);
  expect((await stored(p)).ink).toEqual([split[1]]);
});
test("사진과 여러 획을 함께 이동·회전·축소·복사하고 파일로 복원", async ({
  page: p,
}) => {
  await open(p);
  await pen(p, [100, 150], [200, 150]);
  await pen(p, [100, 200], [200, 200]);
  await p.locator(".toolbar input[type=file]").setInputFiles("public/192.png");
  await click(p, "선택 해제");
  await pen(p, [30, 30], [510, 530]);
  await pen(p, [120, 120], [170, 150]);
  await click(p, "오른쪽으로 90도 회전");
  await click(p, "선택 축소");
  const original = await stored(p);
  expect(original.photos[0].turn).toBe(1);
  expect(original.photos[0].w).toBeCloseTo(336);
  expect(original.ink[0].points[0].x).toBeCloseTo(
    original.ink[0].points.at(-1)!.x,
  );
  await click(p, "선택 복사");
  await click(p, "복제");
  expect((await stored(p)).ink).toHaveLength(4);
  await click(p, "선택 삭제");
  expect((await stored(p)).ink).toEqual(original.ink);
  await click(p, "붙여넣기");
  await click(p, "선택 확대");
  const copy = await stored(p);
  expect(copy.photos).toHaveLength(2);
  expect(copy.photos[1].w).toBeCloseTo(420);
  await click(p, "확대");
  await click(p, "뒤로");
  await click(p, "설정");
  await click(p, "전체 백업");
  const backup = await p.evaluate(() => (window as any).backup);
  await click(p, "닫기");
  await click(p, "이어서 기록하기");
  await click(p, "메모 열기");
  await p.getByLabel("텍스트 메모").fill("새 내용");
  await stored(p);
  await click(p, "뒤로");
  await click(p, "설정");
  await click(p, "전체 복원");
  p.once("dialog", (d) => d.accept());
  await p.locator("dialog input[type=file]").setInputFiles({
    name: "test.readbook",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(backup),
  });
  await click(p, "이어서 기록하기");
  expect((await stored(p)).memo).toBe("");
  await p.reload();
  await click(p, "이어서 기록하기");
  expect((await stored(p)).photos).toEqual(copy.photos);
  expect((await stored(p)).ink).toEqual(copy.ink);
});
test("펜 전용 핀치와 한 손가락 이동 후 필기 좌표", async ({ page: p }) => {
  await open(p);
  await p.setViewportSize({ width: 1280, height: 800 });
  const c = await p.context().newCDPSession(p);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    ...xs: number[]
  ) =>
    c.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: xs.map((x, id) => ({ x, id, y: 350 })),
    });
  await touch("touchStart", 540, 740);
  await touch("touchMove", 440, 840);
  await touch("touchEnd");
  await expect(button(p, "200%")).toBeVisible();
  const r = (await p.locator(".draw").boundingBox())!;
  expect(Math.abs(((640 - r.x) * 900) / r.width - 450)).toBeLessThan(3);
  await touch("touchStart", 600);
  await touch("touchMove", 500);
  await touch("touchEnd");
  await expect
    .poll(async () => Math.round((await p.locator(".draw").boundingBox())!.x))
    .toBe(Math.round(r.x - 100));
  expect((await stored(p)).ink).toHaveLength(0);
  await pen(p, [420, 210], [480, 210]);
  const ink = (await stored(p)).ink;
  expect(ink[0].points[0].x).toBeCloseTo(420, 0);
  expect(ink[0].points[0].y).toBeCloseTo(210, 0);
  await expect
    .poll(() =>
      p.evaluate(() =>
        Math.abs(
          (window as any).sheet.x -
            document.querySelector(".draw")!.getBoundingClientRect().x,
        ),
      ),
    )
    .toBeLessThan(1);
});
test("빠른 지우개가 긴 선과 점을 가로지를 때 필압과 시간 보간", () => {
  const pt = (x: number, y: number, p = 0.5, time = 0) => ({ x, y, p, time });
  const line = {
    points: [pt(0, 100, 0.1), pt(600, 100, 0.9, 600)],
    width: 4,
    color: "#000000",
    marker: false,
  };
  const ink = erase(
    [line, { ...line, points: [pt(300, 130)] }],
    [pt(300, 50), pt(300, 170)],
    { partial: true, diameter: 36 },
  );
  expect(ink).toHaveLength(2);
  expect(ink[0].points.at(-1)!.time).toBe(280);
  expect(ink[1].points[0].p).toBeCloseTo(0.527, 2);
});

test("대화상자 뒤의 펜 입력을 끄고 백업 취소 시 기존 기록 유지", async ({
  page: p,
}) => {
  await open(p);
  await click(p, "기록 정보");
  await expect.poll(() => p.evaluate(() => (window as any).sheet)).toBeNull();
  await click(p, "닫기");
  await p.waitForFunction(() => !!(window as any).sheet);
  await pen(p, [100, 180], [500, 180]);
  const before = await stored(p);
  await click(p, "뒤로");
  await click(p, "설정");
  await click(p, "전체 복원");
  await p.evaluate(() => {
    (window as any).cancelBackup = true;
  });
  const alerts: string[] = [];
  p.on("dialog", async (d) => {
    alerts.push(d.message());
    await d.accept();
  });
  await p.locator("dialog input[type=file]").setInputFiles({
    name: "test.readbook",
    mimeType: "application/octet-stream",
    buffer: Buffer.from('{"books":[],"pages":[],"version":1}'),
  });
  await expect.poll(() => alerts.at(-1)).toContain("가져오기를 취소");
  await p.reload();
  await click(p, "이어서 기록하기");
  expect((await stored(p)).ink).toEqual(before.ink);
});

test("가로·세로 도구 모음, 집중 모드와 노트 옵션, 페이지 이동", async ({
  page: p,
}) => {
  await open(p);
  for (const [width, height] of [
    [1280, 800],
    [768, 1024],
    [800, 1100],
  ]) {
    await p.setViewportSize({ width, height });
    for (const name of ["지우개", "영역 선택", "펜"]) {
      await click(p, name);
      await expect(button(p, name)).toHaveAttribute("aria-pressed", "true");
      for (const bar of [".studioHead", ".toolbar"]) {
        expect(
          await p
            .locator(bar)
            .evaluate(
              (e) => e.scrollWidth <= e.clientWidth && e.clientHeight <= 56,
            ),
        ).toBe(true);
      }
    }
  }
  await click(p, "집중 모드");
  await expect(p.locator(".studioHead")).toBeHidden();
  await click(p, "집중 모드");
  await click(p, "노트 옵션");
  await p.waitForFunction(() => (window as any).sheet === null);
  await p.getByLabel("노트 배경").selectOption("모눈");
  // Android system back dispatches the same cancel event.
  await p.locator("dialog[open]").dispatchEvent("cancel");
  await expect(p.locator("dialog")).toHaveCount(0);
  await p.waitForFunction(() => !!(window as any).sheet);
  await click(p, "페이지 추가");
  await expect(button(p, "페이지 목록")).toHaveText("2 / 2");
  await click(p, "이전 페이지");
  await expect(p.locator(".paper모눈")).toBeVisible();
  await click(p, "다음 페이지");
  await click(p, "페이지 목록");
  await expect(p.locator(".pageRows button[aria-current=page]")).toContainText(
    "노트 2",
  );
  await p.locator(".pageRows button").first().click();
  await expect(button(p, "페이지 목록")).toHaveText("1 / 2");
});

test("짧은 화면에서 메모 입력, 책별 기록 검색과 다크 모드 복원", async ({
  page: p,
}) => {
  await open(p);
  await click(p, "메모 열기");
  await p.setViewportSize({ width: 800, height: 370 });
  const memo = p.getByLabel("텍스트 메모");
  await memo.fill("첫 장에 남긴 질문");
  await expect(memo).toBeInViewport({ ratio: 0.9 });
  await stored(p);
  await p.setViewportSize({ width: 800, height: 1100 });
  await click(p, "뒤로");
  await click(p, "다크 모드");
  await p.locator(".bookMeta button").click();
  await expect(p.getByLabel("책 선택")).not.toHaveValue("");
  await p.getByLabel("기록 검색").fill("질문");
  await p.locator(".records button").click();
  await click(p, "메모 열기");
  await expect(memo).toHaveValue("첫 장에 남긴 질문");
  await click(p, "뒤로");
  await expect(p.getByLabel("기록 검색")).toHaveValue("질문");
  await click(p, "독서 기록");
  await expect(p.getByLabel("책 선택")).toHaveValue("");
  await p.reload();
  await expect(button(p, "라이트 모드")).toBeVisible();
});
