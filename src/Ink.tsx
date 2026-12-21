import { useStylus, digitalInk, tablet } from "./tablet";
import { flushSync } from "react-dom";
import { useRef, useLayoutEffect, type PointerEvent as PE } from "react";
import type { Page, Point, Stroke } from "./data";
import { useNavigation } from "./navigation";
import {
  W,
  H,
  bounds,
  extent,
  inside,
  groupAt,
  occupied,
  transform,
  erase,
  type Box,
  type Drawing,
  type Selection,
  type Rubber,
} from "./drawing";
export type Tool = "펜" | "형광펜" | "지우개" | "영역 선택" | "손";
function segment(ctx: CanvasRenderingContext2D, s: Stroke, a: Point, b: Point) {
  ctx.lineCap = "round";
  ctx.lineWidth = s.width * (s.marker ? 1 : 0.35 + 0.65 * (a.p + b.p));
  ctx.strokeStyle = s.color;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x + 0.001, b.y);
  ctx.stroke();
}
function paint(ctx: CanvasRenderingContext2D, s: Stroke) {
  if (s.marker) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.globalAlpha = 0.36;
    ctx.beginPath();
    for (const p of s.points) ctx.lineTo(p.x, p.y);
    const last = s.points.at(-1)!;
    ctx.lineTo(last.x + 0.01, last.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else s.points.forEach((p, i) => segment(ctx, s, s.points[i - 1] || p, p));
}
// Retain the actual visible vector list, including in-progress erase and
// move previews. Redraw only the changed rectangle and overlapping strokes.
const painted = new WeakMap<HTMLCanvasElement, Stroke[]>();
function render(canvas: HTMLCanvasElement, ink: Stroke[]) {
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  const old = painted.get(canvas);
  painted.set(canvas, ink);
  if (!old || !ink.length) {
    ctx.clearRect(0, 0, W, H);
    for (const s of ink) paint(ctx, s);
    return;
  }
  if (old === ink) return;
  if (ink.length === old.length + 1 && old.every((s, i) => s === ink[i])) {
    paint(ctx, ink.at(-1)!);
    return;
  }
  const before = new Set(old),
    after = new Set(ink);
  let x = W,
    y = H,
    r = 0,
    b = 0;
  function include(s: Stroke) {
    const rect = extent(s);
    x = Math.min(x, Math.floor(rect.x) - 1);
    y = Math.min(y, Math.floor(rect.y) - 1);
    r = Math.max(r, Math.ceil(rect.x + rect.w) + 1);
    b = Math.max(b, Math.ceil(rect.y + rect.h) + 1);
  }
  for (const s of old) if (!after.has(s)) include(s);
  for (const s of ink) if (!before.has(s)) include(s);
  if (r <= x || b <= y) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, r - x, b - y);
  ctx.clip();
  ctx.clearRect(x, y, r - x, b - y);
  for (const s of ink) {
    const q = extent(s);
    if (q.x <= r && q.y <= b && q.x + q.w >= x && q.y + q.h >= y) paint(ctx, s);
  }
  ctx.restore();
}
function css(b: Box) {
  return {
    left: (b.x / W) * 100 + "%",
    top: (b.y / H) * 100 + "%",
    width: (b.w / W) * 100 + "%",
    height: (b.h / H) * 100 + "%",
  };
}
export function Paper({
  page,
  active,
  box,
  setBox,
  commit,
  tool,
  color = "#222222",
  width = 3,
  penOnly,
  rubber = { diameter: 18, partial: false },
  onZoom,
}: {
  page: Page;
  active?: boolean;
  box?: Selection;
  setBox?: (b?: Selection) => void;
  commit?: (d: Drawing) => void;
  tool?: Tool;
  color?: string;
  width?: number;
  penOnly?: boolean;
  rubber?: Rubber;
  onZoom?: (scale: number) => void;
}) {
  const base = useRef<HTMLCanvasElement>(null),
    layer = useRef<HTMLCanvasElement>(null);
  const action = useRef<{
    id: number;
    start: Point;
    stroke: Stroke;
    move?: Selection;
    last?: Point;
    touch: boolean;
    drawing: Drawing;
    tool: Tool;
    scroll: number[];
  } | null>(null);
  const erasing = useRef<{ id: number; ink: Stroke[]; last?: Point } | null>(
    null,
  );
  useStylus(
    layer,
    page.id,
    !!active,
    {
      size: width,
      color,
      marker: tool === "형광펜",
      eraser: tool === "지우개",
      navigate: tool === "영역 선택" || tool === "손",
      ...rubber,
    },
    (packet) => {
      if (!packet.erase) {
        const { points, width, color, marker } = packet;
        if (points.length)
          flushSync(() =>
            commit?.({
              ink: [...page.ink, { points, width, color, marker }],
              photos: page.photos,
            }),
          );
        return;
      }
      const batch =
        erasing.current?.id === packet.id
          ? erasing.current
          : { id: packet.id, ink: page.ink, last: undefined };
      erasing.current = batch;
      if (packet.erase === "cancel") {
        render(base.current!, page.ink);
        erasing.current = null;
        return;
      }
      const next = erase(
        batch.ink,
        packet.points,
        {
          diameter: packet.diameter ?? rubber.diameter,
          partial: packet.partial ?? rubber.partial,
        },
        batch.last,
      );
      if (packet.erase === "preview") {
        if (next !== batch.ink) render(base.current!, next);
        batch.ink = next;
        batch.last = packet.points.at(-1) ?? batch.last;
      } else {
        erasing.current = null;
        if (next !== page.ink)
          flushSync(() => commit?.({ ink: next, photos: page.photos }));
      }
    },
  );
  useNavigation(layer, !!penOnly || tool === "손", onZoom, () => {
    if (action.current && !action.current.touch) return false;
    if (action.current) cancel();
    return true;
  });
  useLayoutEffect(() => render(base.current!, page.ink), [page.ink]);
  function point(e: PointerEvent, r: DOMRect): Point {
    return {
      x: Math.max(0, Math.min(W, ((e.clientX - r.left) * W) / r.width)),
      y: Math.max(0, Math.min(H, ((e.clientY - r.top) * H) / r.height)),
      p: e.pointerType === "pen" ? e.pressure || 0.25 : 0.5,
    };
  }
  function begin(e: PE<HTMLCanvasElement>) {
    if (
      !tool ||
      action.current ||
      (e.button !== 0 && e.button !== 5) ||
      (penOnly && e.pointerType !== "pen" && tool !== "손")
    )
      return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const start = point(e.nativeEvent, e.currentTarget.getBoundingClientRect());
    const mode = e.button === 5 ? "지우개" : tool;
    const move =
      mode === "영역 선택" && box?.group && inside(box, start)
        ? box
        : undefined;
    if (!move) setBox?.();
    const area = e.currentTarget.closest(".desk")!;
    action.current = {
      id: e.pointerId,
      start,
      touch: e.pointerType === "touch",
      stroke: { color, width, marker: mode === "형광펜", points: [] },
      move,
      tool: mode,
      drawing: { ink: page.ink, photos: page.photos },
      scroll: [area.scrollLeft + e.clientX, area.scrollTop + e.clientY],
    };
    drag(e);
  }
  function drag(e: PE<HTMLCanvasElement>) {
    const a = action.current;
    if (!a || a.id !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    const end = point(e.nativeEvent, r),
      s = a.start;
    if (a.tool === "손") {
      e.currentTarget
        .closest(".desk")!
        .scrollTo(a.scroll[0] - e.clientX, a.scroll[1] - e.clientY);
      return;
    }
    if (a.tool === "영역 선택") {
      const m = a.move;
      if (!m) {
        setBox?.({
          x: Math.min(s.x, end.x),
          y: Math.min(s.y, end.y),
          w: Math.abs(end.x - s.x),
          h: Math.abs(end.y - s.y),
        });
        return;
      }
      const moved = transform(page, m.group!, end.x - s.x, end.y - s.y);
      a.drawing = moved.drawing;
      render(base.current!, a.drawing.ink);
      const origin = bounds(m.group!);
      setBox?.({
        ...m,
        x: m.x + moved.box.x - origin.x,
        y: m.y + moved.box.y - origin.y,
        group: moved.box.group,
      });
      return;
    }
    const events = e.nativeEvent.getCoalescedEvents?.();
    const points = events?.length ? events.map((ev) => point(ev, r)) : [end];
    if (a.tool === "지우개") {
      const next = erase(a.drawing.ink, points, rubber, a.last);
      a.last = points.at(-1);
      if (next !== a.drawing.ink) {
        a.drawing.ink = next;
        render(base.current!, next);
      }
      return;
    }
    const ctx = layer.current!.getContext("2d")!;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    for (const p of points) {
      segment(ctx, a.stroke, a.stroke.points.at(-1) || p, p);
      a.stroke.points.push(p);
    }
  }
  function cancel() {
    action.current = null;
    render(layer.current!, []);
    render(base.current!, page.ink);
    setBox?.();
  }
  function end(e: PE<HTMLCanvasElement>) {
    const a = action.current;
    if (!a || a.id !== e.pointerId) return;
    if (e.type === "pointercancel" || e.type === "lostpointercapture")
      return cancel();
    if (a.tool === "지우개" || a.tool === "영역 선택") drag(e);
    action.current = null;
    if (a.tool === "영역 선택" && !a.move) {
      const end = point(e.nativeEvent, e.currentTarget.getBoundingClientRect());
      const b = {
        x: Math.min(end.x, a.start.x),
        y: Math.min(end.y, a.start.y),
        w: Math.abs(end.x - a.start.x),
        h: Math.abs(end.y - a.start.y),
      };
      const group = groupAt(page, b);
      setBox?.(
        occupied(group) && b.w > 1 && b.h > 1 ? { ...b, group } : undefined,
      );
      return;
    }
    if (a.stroke.points.length) {
      a.drawing.ink = [...a.drawing.ink, a.stroke];
      render(layer.current!, []);
    }
    if (a.drawing.ink !== page.ink || a.drawing.photos !== page.photos)
      commit?.(a.drawing);
  }
  const preview = action.current?.move
    ? action.current.drawing.photos
    : page.photos;
  return (
    <div className={"paper paper" + page.paper}>
      {preview.map((p, i) => {
        const angle = p.turn ?? 0;
        const b =
          angle % 2
            ? {
                x: p.x + (p.w - p.h) / 2,
                y: p.y + (p.h - p.w) / 2,
                w: p.h,
                h: p.w,
              }
            : p;
        return (
          <img
            key={i}
            src={p.src}
            alt="노트 사진"
            style={{ ...css(b), transform: "rotate(" + angle * 90 + "deg)" }}
          />
        );
      })}
      <canvas ref={base} width={W * 2} height={H * 2} />
      {active && (
        <canvas
          className="draw"
          aria-label="손글씨 입력"
          ref={layer}
          width={W * 2}
          height={H * 2}
          style={{
            opacity: tool === "형광펜" ? 0.36 : 1,
            cursor: tool === "손" ? "grab" : "crosshair",
          }}
          onPointerDown={begin}
          onPointerMove={drag}
          onLostPointerCapture={end}
          onPointerUp={end}
          onPointerCancel={end}
        />
      )}
      {box && <div className="selection" style={css(box)} />}
    </div>
  );
}

export async function recognize(page: Page, box?: Selection) {
  const ink = box ? groupAt(page, box).ink : page.ink;
  if (!ink.length) throw Error("인식할 필기가 없습니다.");
  if (tablet) return digitalInk(ink);
  // Split lines at clear horizontal gaps. Avoid separating the components of one Korean syllable.
  const bands = ink
    .map((stroke) => {
      let top = H,
        bottom = 0;
      for (const pt of stroke.points) {
        top = Math.min(top, pt.y);
        bottom = Math.max(bottom, pt.y);
      }
      return { top, bottom, strokes: [stroke] };
    })
    .sort((a, b) => a.top - b.top);
  const lines: typeof bands = [];
  for (const band of bands) {
    const prev = lines.at(-1);
    if (
      prev &&
      band.top - prev.bottom < Math.max(6, (prev.bottom - prev.top) * 0.18)
    ) {
      prev.bottom = Math.max(prev.bottom, band.bottom);
      prev.strokes.push(...band.strokes);
    } else lines.push(band);
  }
  const { createWorker, PSM } = await import("tesseract.js");
  const root = new URL(".", location.href).href;
  const worker = await createWorker("kor", 1, {
    langPath: root,
    workerPath: root + "ocr-worker.js",
    corePath: root + "core.wasm.js",
    errorHandler: () => {},
  });
  try {
    const results = [];
    for (const { top, bottom, strokes } of lines) {
      let x = W,
        right = 0;
      for (const s of strokes)
        for (const pt of s.points) {
          x = Math.min(x, pt.x);
          right = Math.max(right, pt.x);
        }
      const canvas = document.createElement("canvas");
      const height = bottom - top;
      const scale = Math.min(3, Math.max(0.5, 52 / height));
      canvas.width = (right - x) * scale + 32;
      canvas.height = height * scale + 32;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(16, 16);
      ctx.scale(scale, scale);
      ctx.translate(-x, -top);
      for (const s of strokes) paint(ctx, { ...s, color: "#000000" });
      await worker.setParameters({
        tessedit_pageseg_mode: height > 130 ? PSM.SINGLE_BLOCK : PSM.RAW_LINE,
      });
      results.push((await worker.recognize(canvas)).data.text.trim());
    }
    return results.filter(Boolean).join("\n");
  } finally {
    await worker.terminate();
  }
}
