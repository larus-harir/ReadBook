import type { Page, Point, Stroke } from "./data";

export const W = 900,
  H = 1200;
export type Drawing = Pick<Page, "photos" | "ink">;
export type Box = { x: number; y: number; w: number; h: number };
export type Selection = Box & { group?: Drawing };
export type Rubber = { partial: boolean; diameter: number };
type XY = Pick<Point, "x" | "y">;
export const clamp = (x: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, x));
export function inside(b: Box, p: XY) {
  return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h;
}

// Clip the unit parameter interval of a segment against a slab.
function clip(
  range: number[],
  start: number,
  delta: number,
  low: number,
  high: number,
) {
  if (Math.abs(delta) < 1e-9) return start >= low && start <= high;
  const a = (low - start) / delta,
    b = (high - start) / delta;
  range[0] = Math.max(range[0], Math.min(a, b));
  range[1] = Math.min(range[1], Math.max(a, b));
  return range[0] <= range[1];
}
export function groupAt(page: Drawing, box: Selection): Drawing {
  if (box.group) return box.group;
  return {
    ink: page.ink.filter((s) =>
      s.points.some((p, i) => {
        const q = s.points[i + 1] ?? p,
          t = [0, 1];
        return (
          clip(t, p.x, q.x - p.x, box.x, box.x + box.w) &&
          clip(t, p.y, q.y - p.y, box.y, box.y + box.h)
        );
      }),
    ),
    photos: page.photos.filter((p) =>
      inside(box, { x: p.x + p.w / 2, y: p.y + p.h / 2 }),
    ),
  };
}
export function withoutSelection(page: Drawing, box: Selection): Drawing {
  const group = groupAt(page, box);
  return {
    ink: page.ink.filter((s) => !group.ink.includes(s)),
    photos: page.photos.filter((p) => !group.photos.includes(p)),
  };
}
export function occupied(d: Drawing) {
  return d.photos.length + d.ink.length > 0;
}
export function bounds(group: Drawing): Selection {
  let x = W,
    y = H,
    right = 0,
    bottom = 0;
  function add(p: XY, pad = 0) {
    x = Math.min(x, p.x - pad);
    y = Math.min(y, p.y - pad);
    right = Math.max(right, p.x + pad);
    bottom = Math.max(bottom, p.y + pad);
  }
  for (const s of group.ink) for (const p of s.points) add(p, s.width * 0.825);
  for (const p of group.photos) {
    add(p);
    add({ x: p.x + p.w, y: p.y + p.h });
  }
  return { x, y, w: right - x, h: bottom - y, group };
}

// Store photos by their displayed bounds. A quarter turn exchanges w and h.
export function transform(
  page: Drawing,
  group: Drawing,
  dx = 0,
  dy = 0,
  scale = 1,
  turn = false,
  copy = false,
) {
  const b = bounds(group);
  const x = b.x + b.w / 2,
    y = b.y + b.h / 2;
  const w = turn ? b.h : b.w,
    h = turn ? b.w : b.h;
  const k = Math.min(scale, W / w, H / h);
  const cx = clamp(x + dx, (k * w) / 2, W - (k * w) / 2),
    cy = clamp(y + dy, (k * h) / 2, H - (k * h) / 2);
  function map<T extends XY>(p: T) {
    return {
      ...p,
      x: cx + k * (turn ? y - p.y : p.x - x),
      y: cy + k * (turn ? p.x - x : p.y - y),
    };
  }
  const ink = group.ink.map((s) => ({
    ...s,
    width: s.width * k,
    points: s.points.map(map),
  }));
  const photos = group.photos.map((p) => {
    const q = map({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
    const width = (turn ? p.h : p.w) * k,
      height = (turn ? p.w : p.h) * k;
    return {
      ...p,
      x: q.x - width / 2,
      y: q.y - height / 2,
      w: width,
      h: height,
      turn: ((p.turn ?? 0) + Number(turn)) % 4,
    };
  });
  function replace<T>(all: T[], before: T[], after: T[]) {
    if (copy) return all.concat(after);
    const changes = new Map(before.map((item, i) => [item, after[i]]));
    return all.map((item) => changes.get(item) ?? item);
  }
  const drawing = {
    ink: replace(page.ink, group.ink, ink),
    photos: replace(page.photos, group.photos, photos),
  };
  return { drawing, box: bounds({ ink, photos }) };
}

// Intersection of segment a..b with the swept eraser disk (a rectangle
// and two round ends). Sparse samples still erase the entire travelled path.
function cut(a: Point, b: Point, u: Point, v: Point, r: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dd = dx * dx + dy * dy;
  let lo = 1,
    hi = 0;
  const length = Math.hypot(v.x - u.x, v.y - u.y);
  if (length) {
    const x = (v.x - u.x) / length,
      y = (v.y - u.y) / length;
    const t = [0, 1],
      ax = a.x - u.x,
      ay = a.y - u.y;
    if (
      clip(t, ax * x + ay * y, dx * x + dy * y, 0, length) &&
      clip(t, ax * y - ay * x, dx * y - dy * x, -r, r)
    ) {
      lo = t[0];
      hi = t[1];
    }
  }
  for (const c of length ? [u, v] : [u]) {
    const x = a.x - c.x,
      y = a.y - c.y;
    if (!dd) {
      if (x * x + y * y <= r * r) return [0, 1];
      continue;
    }
    const mid = -(dx * x + dy * y) / dd;
    const half = Math.sqrt(
      (r * r - (x + dx * mid) ** 2 - (y + dy * mid) ** 2) / dd,
    );
    if (half >= 0 && mid + half >= 0 && mid - half <= 1) {
      lo = Math.min(lo, Math.max(0, mid - half));
      hi = Math.max(hi, Math.min(1, mid + half));
    }
  }
  return lo <= hi ? [lo, hi] : undefined;
}
function between(a: Point, b: Point, t: number): Point {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    p: a.p + (b.p - a.p) * t,
    ...(a.time != null && b.time != null
      ? { time: Math.round(a.time + (b.time - a.time) * t) }
      : {}),
  };
}
const extents = new WeakMap<Stroke, Box>();
export function extent(s: Stroke): Box {
  let box = extents.get(s);
  if (!box) {
    const { x, y, w, h } = bounds({ ink: [s], photos: [] });
    box = { x, y, w, h };
    extents.set(s, box);
  }
  return box;
}
function split(
  s: Stroke,
  u: Point,
  v: Point,
  rubber: Rubber,
): Stroke[] | undefined {
  const radius = rubber.diameter / 2;
  const box = extent(s);
  if (
    Math.max(u.x, v.x) + radius < box.x ||
    Math.min(u.x, v.x) - radius > box.x + box.w ||
    Math.max(u.y, v.y) + radius < box.y ||
    Math.min(u.y, v.y) - radius > box.y + box.h
  )
    return;
  const parts: Stroke[] = [];
  let head: Point[] = [s.points[0]],
    touched = false;
  for (let i = 1; i < Math.max(2, s.points.length); i++) {
    const a = s.points[i - 1],
      b = s.points[i] ?? a;
    const width = s.width * (s.marker ? 1 : 0.35 + 0.65 * (a.p + b.p));
    const gap = cut(a, b, u, v, radius + width / 2);
    if (!gap) {
      head.push(b);
      continue;
    }
    if (!rubber.partial) return [];
    touched = true;
    if (gap[0] > 0) head.push(between(a, b, gap[0]));
    if (head.length > 1) parts.push({ ...s, points: head });
    head = gap[1] < 1 ? [between(a, b, gap[1]), b] : [];
  }
  if (!touched) return;
  if (head.length > 1) parts.push({ ...s, points: head });
  return parts;
}
export function erase(
  ink: Stroke[],
  path: Point[],
  rubber: Rubber,
  previous?: Point,
) {
  for (const v of path) {
    const u = previous ?? v;
    let next: Stroke[] | undefined;
    for (let i = 0; i < ink.length; i++) {
      const s = ink[i],
        parts = split(s, u, v, rubber);
      if (parts) {
        next ??= ink.slice(0, i);
        next.push(...parts);
      } else next?.push(s);
    }
    ink = next ?? ink;
    previous = v;
  }
  return ink;
}

// For transcription, never include the off-screen tail of a crossing stroke.
// The editing selection intentionally keeps entire strokes.
export function cropInk(ink: Stroke[], b: Box): Stroke[] {
  const pieces: Stroke[] = [];
  for (const s of ink) {
    if (s.points.every((p) => inside(b, p))) {
      pieces.push(s);
      continue;
    }
    let part: Point[] | undefined;
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1],
        z = s.points[i],
        t: [number, number] = [0, 1];
      if (
        !clip(t, a.x, z.x - a.x, b.x, b.x + b.w) ||
        !clip(t, a.y, z.y - a.y, b.y, b.y + b.h)
      ) {
        part = undefined;
        continue;
      }
      if (!part) {
        part = [between(a, z, t[0])];
        pieces.push({ ...s, points: part });
      }
      part.push(between(a, z, t[1]));
      if (t[1] < 1) part = undefined;
    }
  }
  return pieces;
}
