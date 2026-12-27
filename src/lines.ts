import type { Stroke } from "./data";
import { bounds, clamp, cropInk, extent, type Selection } from "./drawing";

export function selectedInk(all: Stroke[], box?: Selection) {
  const pen = (box?.group?.ink ?? all).filter((s) => !s.marker);
  const strokes = box ? cropInk(pen, box) : pen;
  if (!strokes.length)
    throw Error("인식할 펜 필기가 없습니다. 형광펜과 사진은 제외됩니다.");
  if (strokes.reduce((count, s) => count + s.points.length, 0) > 120000)
    throw Error("필기가 많습니다. 영역을 나눠 선택해 주세요.");
  return strokes;
}

type Band = {
  top: number;
  bottom: number;
  items: ReturnType<typeof describe>[];
};
function describe(s: Stroke, index: number) {
  const { x, y, w, h } = extent(s);
  return { s, index, x, y, w, h, mid: y + h / 2 };
}

export function splitLines(ink: Stroke[]) {
  const items = ink.map(describe);
  // Estimate character height from the taller components of Korean syllables.
  const sizes = items
    .map((a) => a.h)
    .filter((h) => h > 6 && h < 120)
    .sort((a, b) => a - b);
  const size = clamp(sizes[Math.floor(sizes.length * 0.8)] ?? 25, 12, 85);
  const bands: Band[] = [];
  let skipped = 0;
  for (const a of items.sort((a, b) => a.mid - b.mid)) {
    // Be conservative with short horizontal vowels and punctuation.
    if (
      (a.w > Math.max(100, size * 4) && a.h < Math.max(9, a.w * 0.045)) ||
      (a.h > Math.max(135, 3 * size) && a.w < a.h * 0.09) ||
      (a.w > size * 4 && a.h > size * 3)
    ) {
      skipped++;
      continue;
    }
    const last = bands.at(-1);
    if (
      !last ||
      a.y - last.bottom > size * 0.31 ||
      (a.mid - last.top > size * 1.12 && a.y > last.bottom - size * 0.15)
    ) {
      bands.push({ top: a.y, bottom: a.y + a.h, items: [a] });
    } else {
      last.items.push(a);
      last.top = Math.min(last.top, a.y);
      last.bottom = Math.max(last.bottom, a.y + a.h);
    }
  }
  if (!bands.length)
    throw Error(
      "글자를 구분하지 못했습니다. 글씨만 선택하거나 AI 정밀 변환을 사용하세요.",
    );
  // Keep stroke order within a line. A later pen session can have a lower
  // MotionEvent uptime, so never sort the page by timestamp.
  const lines = bands.map(({ top, items }, i) => {
    const ordered = items.sort((a, b) => a.index - b.index).map((a) => a.s);
    const { x, y, w, h } = bounds({ ink: ordered, photos: [] });
    const scale = clamp(48 / Math.max(h, 1), 0.4, 4);
    let lastTime = -1;
    const timed = ordered.every((s) =>
      s.points.every((p) => {
        if (p.time == null || p.time < lastTime) return false;
        lastTime = p.time;
        return true;
      }),
    );
    const origin = ordered[0].points[0].time ?? 0;
    return {
      width: w * scale + 12,
      height: h * scale + 12,
      paragraph: i > 0 && top - bands[i - 1].bottom > 1.15 * size,
      ink: ordered.map((s) => ({
        points: s.points.map((p) => ({
          x: (p.x - x) * scale + 6,
          y: (p.y - y) * scale + 6,
          ...(timed ? { time: Math.round(p.time! - origin) } : {}),
        })),
      })),
    };
  });
  if (lines.length > 60)
    throw Error("한 번에 60줄까지 인식할 수 있습니다. 영역을 나눠 주세요.");
  return { lines, skipped };
}
export type InkLine = ReturnType<typeof splitLines>["lines"][number];
export type Reading = { choices: string[]; paragraph: boolean };
export const unreadable = "[판독 불가]";
export function compose(lines: Reading[]) {
  return lines
    .map(
      ({ choices, paragraph }) =>
        (paragraph ? "\n" : "") + (choices[0] || unreadable),
    )
    .join("\n");
}
export function includesReading(saved: string, result: string) {
  const normalize = (s: string) =>
    s.normalize("NFC").trim().replace(/\s+/g, " ");
  return (" " + normalize(saved) + " ").includes(" " + normalize(result) + " ");
}
