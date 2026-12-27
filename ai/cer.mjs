// Run locally with an array of {reference, old?, basic?, ai?, msOld?, msBasic?, msAi?}.
// Only aggregate scores are printed. No text or API calls.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
function symbols(s) {
  return Array.from(s.normalize("NFC").replace(/\r\n?/g, "\n"));
}
export function distance(reference, result) {
  const a = symbols(reference),
    b = symbols(result);
  if (!a.length || a.length * b.length > 16000000)
    throw Error("정답을 입력하고 긴 기록은 문단별로 나눠 주세요.");
  let prev = Array.from({ length: b.length + 1 }, (_, ins) => ({
    edits: ins,
    ins,
    del: 0,
    sub: 0,
  }));
  for (let i = 1; i <= a.length; i++) {
    const row = [{ edits: i, ins: 0, del: i, sub: 0 }];
    for (let j = 1; j <= b.length; j++) {
      const diag = prev[j - 1],
        up = prev[j],
        left = row[j - 1];
      if (a[i - 1] === b[j - 1]) row.push(diag);
      else if (diag.edits <= Math.min(up.edits, left.edits))
        row.push({ ...diag, edits: diag.edits + 1, sub: diag.sub + 1 });
      else if (up.edits <= left.edits)
        row.push({ ...up, edits: up.edits + 1, del: up.del + 1 });
      else row.push({ ...left, edits: left.edits + 1, ins: left.ins + 1 });
    }
    prev = row;
  }
  return { ...prev.at(-1), length: a.length };
}
export function evaluate(cases) {
  return ["old", "basic", "ai"].map((method) => {
    const totals = {
      method,
      count: 0,
      length: 0,
      sub: 0,
      del: 0,
      ins: 0,
      exact: 0,
    };
    const times = [];
    for (const item of cases) {
      if (typeof item[method] !== "string") continue;
      const diff = distance(item.reference, item[method]);
      totals.count++;
      for (const key of ["length", "sub", "del", "ins"])
        totals[key] += diff[key];
      if (diff.edits === 0) totals.exact++;
      const time = item["ms" + method[0].toUpperCase() + method.slice(1)];
      if (Number.isFinite(time)) times.push(time);
    }
    return {
      ...totals,
      cer: totals.length
        ? (totals.sub + totals.del + totals.ins) / totals.length
        : null,
      meanMs: times.length
        ? times.reduce((a, b) => a + b) / times.length
        : null,
    };
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const cases = JSON.parse(readFileSync(process.argv[2], "utf8"));
  console.table(evaluate(cases));
}
