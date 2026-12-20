import { useStylus, digitalInk, tablet } from "./tablet";
import { flushSync } from "react-dom";
import { useRef, useLayoutEffect, type PointerEvent as PE } from "react";
import type { Page, Point, Stroke } from "./data";
export const W = 900,
  H = 1200;
export type Tool = "펜" | "형광펜" | "지우개" | "영역 선택" | "손";
export type Box = { x: number; y: number; w: number; h: number };
export type Drawing = Pick<Page, "photos" | "ink">;
function inside(b: Box, p: { x: number; y: number }) {
  return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.w && p.y <= b.y + b.h;
}
function selected(b: Box, s: Stroke) {
  return s.points.some((p) => inside(b, p));
}
export function withoutSelection(page: Page, box: Box): Drawing {
  return {
    ink: page.ink.filter((s) => !selected(box, s)),
    photos: page.photos.filter(
      (p) => !inside(box, { x: p.x + p.w / 2, y: p.y + p.h / 2 }),
    ),
  };
}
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
function render(canvas: HTMLCanvasElement, ink: Stroke[]) {
  const ctx = canvas.getContext("2d")!;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.clearRect(0, 0, W, H);
  for (const stroke of ink) paint(ctx, stroke);
}
function hit(s: Stroke, p: Point) {
  return s.points.some((a, i) => {
    const b = s.points[i + 1] || a,
      x = b.x - a.x,
      y = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)),
    );
    return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t) < s.width / 2 + 9;
  });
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
}: {
  page: Page;
  active?: boolean;
  box?: Box;
  setBox?: (b?: Box) => void;
  commit?: (d: Drawing) => void;
  tool?: Tool;
  color?: string;
  width?: number;
  penOnly?: boolean;
}) {
  const base = useRef<HTMLCanvasElement>(null),
    layer = useRef<HTMLCanvasElement>(null);
  const action = useRef<{
    id: number;
    start: Point;
    stroke: Stroke;
    move?: Box;
    drawing: Drawing;
    tool: Tool;
    scroll: number[];
  } | null>(null);
  useStylus(
    layer,
    page.id,
    !!active && (tool === "펜" || tool === "형광펜"),
    { size: width, color, marker: tool === "형광펜", penOnly },
    (stroke) =>
      flushSync(() =>
        commit?.({ ink: [...page.ink, stroke], photos: page.photos }),
      ),
  );
  const previous = useRef<Stroke[]>([]);
  useLayoutEffect(() => {
    const old = previous.current;
    if (
      page.ink.length === old.length + 1 &&
      old.every((s, i) => s === page.ink[i])
    ) {
      const ctx = base.current!.getContext("2d")!;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      paint(ctx, page.ink.at(-1)!);
    } else render(base.current!, page.ink);
    previous.current = page.ink;
  }, [page.ink]);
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
      mode === "영역 선택" && box && inside(box, start) ? box : undefined;
    if (!move) setBox?.();
    const area = e.currentTarget.closest(".desk")!;
    action.current = {
      id: e.pointerId,
      start,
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
      const strokes = page.ink.filter((st) => selected(m, st));
      let left = m.x,
        top = m.y,
        right = m.x + m.w,
        bottom = m.y + m.h;
      for (const st of strokes)
        for (const p of st.points) {
          left = Math.min(left, p.x);
          top = Math.min(top, p.y);
          right = Math.max(right, p.x);
          bottom = Math.max(bottom, p.y);
        }
      const photos = page.photos.filter((p) =>
        inside(m, { x: p.x + p.w / 2, y: p.y + p.h / 2 }),
      );
      for (const p of photos) {
        left = Math.min(left, p.x);
        top = Math.min(top, p.y);
        right = Math.max(right, p.x + p.w);
        bottom = Math.max(bottom, p.y + p.h);
      }
      const dx = Math.max(-left, Math.min(W - right, end.x - s.x)),
        dy = Math.max(-top, Math.min(H - bottom, end.y - s.y));
      const shift = <T extends { x: number; y: number }>(p: T) => ({
        ...p,
        x: p.x + dx,
        y: p.y + dy,
      });
      a.drawing = {
        ink: page.ink.map((st) =>
          strokes.includes(st) ? { ...st, points: st.points.map(shift) } : st,
        ),
        photos: page.photos.map((p) => (photos.includes(p) ? shift(p) : p)),
      };
      render(base.current!, a.drawing.ink);
      setBox?.(shift(m));
      return;
    }
    const events = e.nativeEvent.getCoalescedEvents?.();
    const points = events?.length ? events.map((ev) => point(ev, r)) : [end];
    if (a.tool === "지우개") {
      const next = a.drawing.ink.filter(
        (st) => !points.some((p) => hit(st, p)),
      );
      if (next.length !== a.drawing.ink.length) {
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
  function end(e: PE<HTMLCanvasElement>) {
    const a = action.current;
    if (!a || a.id !== e.pointerId) return;
    action.current = null;
    if (a.stroke.points.length) a.drawing.ink = [...a.drawing.ink, a.stroke];
    if (a.drawing.ink !== page.ink) commit?.(a.drawing);
    render(layer.current!, []);
  }
  return (
    <div className={"paper paper" + page.paper}>
      {page.photos.map((p, i) => (
        <img key={i} src={p.src} alt="노트 사진" style={css(p)} />
      ))}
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

export async function recognize(page: Page, box?: Box) {
  const ink = box ? page.ink.filter((s) => selected(box, s)) : page.ink;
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
