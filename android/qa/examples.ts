// Original synthetic pen paths, not user samples. Units are notebook coordinates.
import { splitLines, selectedInk } from "../../src/lines";
import type { Stroke } from "../../src/data";
const glyphs: Record<string, number[][]> = {
  가: [
    [1, 4, 16, 4, 15, 11, 11, 17, 3, 24],
    [22, 1, 22, 29],
    [22, 14, 29, 14],
  ],
  나: [
    [2, 4, 2, 20, 4, 22, 16, 21],
    [21, 1, 21, 29],
    [21, 14, 29, 14],
  ],
  너: [
    [2, 4, 2, 22, 5, 23, 17, 21],
    [13, 12, 24, 12],
    [24, 1, 24, 29],
  ],
  니: [
    [2, 4, 2, 21, 5, 22, 16, 21],
    [24, 1, 24, 29],
  ],
  체: [
    [7, 2, 12, 3],
    [1, 8, 16, 7],
    [10, 8, 8, 15, 1, 23],
    [9, 14, 16, 21],
    [14, 12, 20, 12],
    [20, 2, 20, 27],
    [27, 1, 27, 30],
  ],
  다: [
    [16, 4, 2, 4, 2, 21, 6, 22, 17, 21],
    [22, 1, 22, 29],
    [22, 14, 29, 14],
  ],
};
function sample(expected: string) {
  let time = 100;
  const ink: Stroke[] = [];
  expected.split("\n").forEach((line, row) => {
    for (const [col, c] of Array.from(line).entries()) {
      for (const stroke of glyphs[c]) {
        const points = [];
        for (let n = 0; n < stroke.length; n += 2) {
          points.push({
            x: stroke[n] + 40 + col * 33,
            y: stroke[n + 1] + 80 + row * 43,
            p: 0.7,
            time: (time += 32),
          });
        }
        time += 50;
        ink.push({ color: "#242d38", marker: false, width: 2, points });
      }
    }
  });
  return { expected, ink, lines: splitLines(selectedInk(ink)).lines };
}
console.log(
  JSON.stringify(
    ["나", "니체", "가나다", "나\n너", "니체\n가나다"].map(sample),
  ),
);
