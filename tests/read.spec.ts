import { test, expect, type Page } from "@playwright/test";
const btn = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const note = (p: Page) => p.getByLabel("텍스트 메모");
async function register(p: Page, title = "종이책 테스트") {
  await p.goto("/");
  await btn(p, "책 등록").click();
  await p.getByLabel("책 제목").fill(title);
  await btn(p, "등록하고 필기 시작").click();
  await expect(p.locator(".saved")).toHaveText("저장됨");
}
async function draw(p: Page, paths: number[][][]) {
  const rect = (await p.locator(".draw").boundingBox())!;
  for (const path of paths) {
    const [[x, y], ...rest] = path;
    const k = rect.width / 900;
    await p.mouse.move(rect.x + x * k, rect.y + y * k);
    await p.mouse.down();
    for (const [x, y] of rest)
      await p.mouse.move(rect.x + x * k, rect.y + y * k, { steps: 3 });
    await p.mouse.up();
  }
}
async function ink(p: Page) {
  return p
    .locator(".sheet canvas")
    .first()
    .evaluate((c: HTMLCanvasElement) =>
      c
        .getContext("2d")!
        .getImageData(0, 0, c.width, c.height)
        .data.some((v) => v > 0),
    );
}
test("등록, 필기, 오프라인 재실행, 한국어 인식, 교정 및 검색", async ({
  page: p,
  context,
}) => {
  const external: string[] = [];
  context.on("request", (r) => {
    if (
      /^https?:/.test(r.url()) &&
      !r.url().startsWith("http://localhost:4173/")
    )
      external.push(new URL(r.url()).host);
  });
  await register(p);
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await draw(p, [
    [
      [130, 95],
      [130, 102],
    ],
    [
      [100, 105],
      [160, 105],
    ],
    Array.from({ length: 19 }, (_, i) => [
      130 + 19 * Math.cos((i * Math.PI) / 9),
      129 + 15 * Math.sin((i * Math.PI) / 9),
    ]),
    [
      [175, 90],
      [175, 155],
    ],
    [
      [175, 121],
      [195, 121],
    ],
    [
      [120, 154],
      [120, 178],
      [177, 178],
    ],
    [
      [218, 96],
      [284, 96],
      [280, 121],
    ],
    [
      [206, 130],
      [303, 130],
    ],
    [
      [220, 143],
      [287, 143],
      [287, 159],
      [220, 159],
      [220, 177],
      [290, 177],
    ],
  ]);
  await expect.poll(() => ink(p)).toBe(true);
  await note(p).fill("임시 메모");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await context.setOffline(true);
  const q = await context.newPage();
  await p.close();
  await q.goto("/");
  await btn(q, "이어서 기록하기").click();
  await expect(note(q)).toHaveValue("임시 메모");
  expect(await ink(q)).toBe(true);
  await btn(q, "텍스트 변환").click();
  await btn(q, "전체 필기 인식").click();
  await expect(q.getByRole("status")).toHaveText(/인식 결과|글자를 읽지/, {
    timeout: 18000,
  });
  const text = q.locator("textarea");
  await expect(text).toHaveValue("한글");
  await text.fill("한글 교정본");
  await expect(q.locator(".saved")).toHaveText("저장됨");
  await btn(q, "뒤로").click();
  await btn(q, "검색").click();
  await q.getByRole("searchbox").fill("없는구절");
  await expect(q.locator(".empty")).toBeVisible();
  await q.getByRole("searchbox").fill("교정본");
  await q.locator(".records button").click();
  await btn(q, "텍스트 변환").click();
  await expect(q.locator("textarea")).toHaveValue("한글 교정본");
  expect(external).toEqual([]);
});
test("펜 전용, 실행 취소, 다시 실행, 페이지 및 재독", async ({ page: p }) => {
  await register(p);
  const path = [
    [
      [110, 110],
      [180, 190],
    ],
  ];
  await btn(p, "펜 전용").click();
  await draw(p, path);
  expect(await ink(p)).toBe(false);
  await btn(p, "펜 전용").click();
  await draw(p, path);
  await btn(p, "실행 취소").click();
  expect(await ink(p)).toBe(false);
  await btn(p, "다시 실행").click();
  expect(await ink(p)).toBe(true);
  await btn(p, "페이지 추가").click();
  expect(await ink(p)).toBe(false);
  await btn(p, "이전 페이지").click();
  expect(await ink(p)).toBe(true);
  await btn(p, "페이지 목록").click();
  p.once("dialog", (d) => d.accept());
  await btn(p, "새 회차 시작").click();
  await btn(p, "기록 정보").click();
  await expect(p.getByRole("dialog")).toContainText("2회차");
});
test("모바일 긴 제목과 메모", async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 780 });
  await register(p, "아주 긴 제목".repeat(14));
  await btn(p, "메모 열기").click();
  await note(p).fill("휴대폰 기록");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await btn(p, "뒤로").click();
  await expect(btn(p, "이어서 기록하기")).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await btn(p, "이어서 기록하기").click();
  await expect(note(p)).toHaveValue("휴대폰 기록");
});
test("백업, 손상된 파일 거절, 복원", async ({ page: p }) => {
  await register(p);
  await note(p).fill("백업할 내용");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await btn(p, "뒤로").click();
  await btn(p, "설정").click();
  const saved = p.waitForEvent("download");
  await btn(p, "전체 백업").click();
  const file = await (await saved).path();
  await btn(p, "전체 복원").click();
  const input = p.locator("dialog input[type=file]");
  const alert = p.waitForEvent("dialog");
  await input.setInputFiles({
    name: "bad.readbook",
    mimeType: "text/plain",
    buffer: Buffer.from("{}"),
  });
  const dialog = await alert;
  expect(dialog.message()).toContain("올바른 백업");
  await dialog.accept();
  await btn(p, "닫기").click();
  await btn(p, "이어서 기록하기").click();
  await note(p).fill("다른 내용");
  await btn(p, "뒤로").click();
  await btn(p, "설정").click();
  p.once("dialog", (d) => d.accept());
  await input.setInputFiles(file);
  await btn(p, "이어서 기록하기").click();
  await expect(note(p)).toHaveValue("백업할 내용");
});
test("두 탭에서 저장 충돌이 발생해도 먼저 저장한 페이지 보존", async ({
  page: p,
  context,
}) => {
  await register(p);
  const q = await context.newPage();
  await q.goto("/");
  await btn(q, "이어서 기록하기").click();
  await note(p).fill("먼저 저장한 내용");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await note(q).fill("다른 창의 내용");
  await expect(q.locator(".error")).toContainText("다른 창");
  await q.close();
  await p.reload();
  await btn(p, "이어서 기록하기").click();
  await expect(note(p)).toHaveValue("먼저 저장한 내용");
});
test("가상 펜 필압, 영역 이동, 지우개 및 사진 삽입", async ({ page: p }) => {
  await p.setViewportSize({ width: 1024, height: 768 });
  await register(p);
  await btn(p, "펜 전용").click();
  const drawLayer = p.locator(".draw");
  const r = (await drawLayer.boundingBox())!;
  const cdp = await p.context().newCDPSession(p);
  for (const [i, force] of [0.2, 0.8, 0].entries()) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: (["mousePressed", "mouseMoved", "mouseReleased"] as const)[i],
      pointerType: "pen",
      button: "left",
      buttons: i === 2 ? 0 : 1,
      force,
      x: r.x + 90 + 40 * i,
      y: r.y + 90,
    });
  }
  await expect.poll(() => ink(p)).toBe(true);
  await expect(p.locator(".saved")).toHaveText("저장됨");
  const pressure = await p.evaluate(async () => {
    const req = indexedDB.open("reader-library");
    return new Promise<number[]>((resolve) => {
      req.onsuccess = () => {
        const all = req.result
          .transaction("pages")
          .objectStore("pages")
          .getAll();
        all.onsuccess = () =>
          resolve(all.result[0].ink[0].points.map((pt: { p: number }) => pt.p));
      };
    });
  });
  expect(pressure[0]).toBeCloseTo(0.2);
  expect(pressure.at(-1)).toBeCloseTo(0.8);
  await btn(p, "펜 전용").click();
  await btn(p, "영역 선택").click();
  await draw(p, [
    [
      [50, 50],
      [170, 150],
    ],
    [
      [100, 100],
      [300, 100],
    ],
  ]);
  await expect(p.locator(".selection")).toHaveCSS("left", /2[0-9][0-9]px/);
  await btn(p, "지우개").click();
  await draw(p, [
    [
      [280, 95],
      [320, 95],
    ],
  ]);
  expect(await ink(p)).toBe(false);
  await p.locator(".toolbar input[type=file]").setInputFiles("public/192.png");
  await expect(p.locator(".sheet img")).toBeVisible();
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await p.reload();
  await btn(p, "이어서 기록하기").click();
  await expect(p.locator(".sheet img")).toBeVisible();
});
test("서로 다른 서재를 파일로 병합하고 중복 방지", async ({
  page: p,
  browser,
}) => {
  await register(p, "첫 번째 책");
  await note(p).fill("기록 하나");
  await btn(p, "뒤로").click();
  await btn(p, "설정").click();
  const saved = p.waitForEvent("download");
  await btn(p, "전체 백업").click();
  const file = await (await saved).path();
  const q = await browser.newPage();
  await register(q, "두 번째 책");
  await btn(q, "뒤로").click();
  for (let i = 0; i < 2; i++) {
    await btn(q, "설정").click();
    q.once("dialog", (d) => d.accept());
    await q.locator("dialog input[type=file]").setInputFiles(file);
    await expect(q.locator(".book")).toHaveCount(2);
    await expect(q.getByRole("dialog")).toHaveCount(0);
  }
  await q.locator(".book").filter({ hasText: "첫 번째 책" }).click();
  await expect(note(q)).toHaveValue("기록 하나");
  await q.close();
});
test("기록 분류, 다른 책 참고, 텍스트 내보내기", async ({ page: p }) => {
  await register(p, "첫 책");
  await note(p).fill("참고할 첫 문장");
  await btn(p, "기록 정보").click();
  await p.getByLabel("책 쪽수").fill("35");
  await p.getByLabel("기록 유형").selectOption("나의 해석");
  await p.getByLabel("장 제목").fill("첫 장");
  await btn(p, "완료").click();
  await btn(p, "뒤로").click();
  await register(p, "다른 책");
  await btn(p, "참고").click();
  await p.locator(".records button").filter({ hasText: "나의 해석" }).click();
  await expect(p.locator(".reference")).toContainText("참고할 첫 문장");
  await p.getByLabel("참고하며 글쓰기").fill("두 번째 해석");
  await btn(p, "내보내기").click();
  const download = p.waitForEvent("download");
  await btn(p, "Markdown").click();
  const fs = await import("node:fs/promises");
  const contents = await fs.readFile(await (await download).path(), "utf8");
  expect(contents).toContain("두 번째 해석");
  expect(contents).not.toContain("참고할 첫 문장");
});
test("한 세션 안에서 여러 페이지를 열고 다시 찾기", async ({ page: p }) => {
  await register(p);
  await note(p).fill("앞 페이지");
  await btn(p, "페이지 추가").click();
  await note(p).fill("뒷 페이지");
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await btn(p, "뒤로").click();
  await btn(p, "독서 기록").click();
  await p.getByLabel("기록 정렬").selectOption("세션별");
  await expect(p.locator(".session")).toHaveCount(1);
  await expect(p.locator(".session .records button")).toHaveCount(2);
  await p.locator(".session button").filter({ hasText: "앞 페이지" }).click();
  await expect(note(p)).toHaveValue("앞 페이지");
});
test("태블릿 연결 형식, 필압 저장과 디지털 잉크 결과 보존", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const win = window as any;
    win.Tablet = {
      postMessage(raw: string) {
        const m = JSON.parse(raw);
        if (m.type === "bounds") win.sheet = m.sheet;
        if (m.type === "recognize")
          win.inkResult(m.id, m.ink.length === 1 ? "테스트 결과" : "");
      },
    };
  });
  await register(p);
  await p.waitForFunction(() => !!(window as any).sheet);
  await p.evaluate(() => {
    const w = window as any;
    w.receiveInk({
      page: w.sheet.page,
      id: 1,
      points: [
        { x: 100, y: 100, p: 0.5, time: 101 },
        { x: 150, y: 140, p: 0.8, time: 140 },
      ],
      marker: false,
      width: 4,
      color: "#535353",
    });
  });
  await expect(p.locator(".saved")).toHaveText("저장됨");
  await p.reload();
  await btn(p, "이어서 기록하기").click();
  expect(await ink(p)).toBe(true);
  await btn(p, "텍스트 변환").click();
  await btn(p, "전체 필기 인식").click();
  await expect(p.locator("textarea")).toHaveValue("테스트 결과");
});
