import { useLayoutEffect, useRef } from "react";
import { clamp } from "./drawing";

type Contact = { x: number; y: number };
function center(touches: Map<number, Contact>) {
  const [a, b] = touches.values();
  return b
    ? {
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      }
    : { ...a, distance: 0 };
}

function paperPoint(sheet: HTMLElement, from: Contact) {
  const r = sheet.getBoundingClientRect();
  return { x: (from.x - r.left) / r.width, y: (from.y - r.top) / r.height };
}

// Keep the point under the midpoint of the fingers anchored to the page.
// Resize the same sheet and canvas elements throughout the gesture.
export function resize(
  desk: HTMLElement,
  scale: number,
  from: Contact,
  to = from,
  origin?: Contact,
) {
  const sheet = desk.querySelector<HTMLElement>(".sheet")!;
  const { x, y } = origin ?? paperPoint(sheet, from);
  sheet.style.width = scale + "%";
  sheet.style.maxWidth = scale * 9 + "px";
  const after = sheet.getBoundingClientRect();
  desk.scrollBy(
    after.left + x * after.width - to.x,
    after.top + y * after.height - to.y,
  );
}

export function useNavigation(
  layer: React.RefObject<HTMLCanvasElement | null>,
  pan: boolean,
  onZoom: ((zoom: number) => void) | undefined,
  cancel: () => boolean,
) {
  const config = useRef({ pan, cancel });
  config.current = { pan, cancel };
  useLayoutEffect(() => {
    if (!layer.current || !onZoom) return;
    const desk = layer.current.closest<HTMLElement>(".desk")!;
    const sheet = desk.querySelector<HTMLElement>(".sheet")!;
    const touches = new Map<number, Contact>();
    let navigating = false,
      zoom = 100;
    let origin: Contact,
      anchor: ReturnType<typeof center>,
      startZoom = 100;
    function reset() {
      anchor = center(touches);
      // A scroll limit can clip one intermediate finger move. Keep the
      // original paper point until a finger is added or removed.
      if (touches.size === 2) origin = paperPoint(sheet, anchor);
      startZoom = zoom = parseFloat(sheet.style.width);
    }
    function event(e: PointerEvent) {
      if (e.pointerType !== "touch") return;
      if (e.type === "pointerdown") {
        if (touches.size >= 2 || e.width > 65 || e.height > 65) {
          e.stopPropagation();
          return;
        }
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (config.current.pan || touches.size === 2) {
          if (!config.current.cancel()) {
            touches.delete(e.pointerId);
            e.stopPropagation();
            return;
          }
          navigating = true;
          desk.setPointerCapture(e.pointerId);
          reset();
        }
      } else if (!touches.has(e.pointerId)) return;
      if (navigating) e.stopPropagation();
      if (e.type === "pointermove" && navigating) {
        touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const next = center(touches);
        if (touches.size === 2) {
          zoom = clamp(
            Math.round((startZoom * next.distance) / anchor.distance),
            60,
            300,
          );
          resize(desk, zoom, anchor, next, origin);
        } else desk.scrollBy(anchor.x - next.x, anchor.y - next.y);
        anchor = { ...next, distance: anchor.distance };
      }
      if (e.type === "pointerup" || e.type === "pointercancel") {
        touches.delete(e.pointerId);
        if (!navigating) return;
        if (touches.size) reset();
        else {
          navigating = false;
          onZoom!(zoom);
          desk.dispatchEvent(new Event("geometry"));
        }
      }
    }
    const types = [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
    ] as const;
    for (const type of types) desk.addEventListener(type, event, true);
    return () => {
      for (const type of types) desk.removeEventListener(type, event, true);
    };
  }, [layer, onZoom]);
}
