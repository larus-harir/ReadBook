import { useLayoutEffect, useRef } from "react";
import type { Stroke } from "./data";
declare global {
  interface Window {
    Tablet?: { postMessage: (s: string) => void };
    receiveInk?: (s: Stroke & { id: number; page: string }) => void;
    inkResult?: (id: number, text: string) => void;
  }
}
export const tablet = !!window.Tablet;
export function send(type: string, body: object) {
  window.Tablet?.postMessage(JSON.stringify({ type, ...body }));
}

export function useStylus(
  layer: React.RefObject<HTMLCanvasElement | null>,
  page: string,
  enabled: boolean,
  options: object,
  append: (stroke: Stroke) => void,
) {
  const handler = useRef(append);
  handler.current = append;
  useLayoutEffect(() => {
    if (!tablet || !enabled || !layer.current) return;
    const el = layer.current;
    const scroll = el.closest(".desk")!;
    function sync() {
      const r = el.getBoundingClientRect(),
        d = scroll.getBoundingClientRect();
      send("bounds", {
        sheet: document.querySelector("dialog[open]")
          ? null
          : {
              ...options,
              page,
              viewport: innerWidth,
              x: r.x,
              y: r.y,
              width: r.width,
              left: Math.max(r.left, d.left),
              right: Math.min(r.right, d.right),
              top: Math.max(r.top, d.top),
              bottom: Math.min(r.bottom, d.bottom),
            },
      });
    }
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    observer.observe(scroll);
    const dialogs = new MutationObserver(sync);
    dialogs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    scroll.addEventListener("scroll", sync);
    window.receiveInk = ({ id, page: target, ...stroke }) => {
      if (page === target) handler.current(stroke);
      requestAnimationFrame(() => send("painted", { id }));
    };
    sync();
    return () => {
      delete window.receiveInk;
      observer.disconnect();
      dialogs.disconnect();
      scroll.removeEventListener("scroll", sync);
      send("bounds", { sheet: null });
    };
  }, [enabled, page, JSON.stringify(options)]);
}
let sequence = 0;
const pending = new Map<number, (s: string) => void>();
window.inkResult = (id, text) => pending.get(id)?.(text);
export function digitalInk(ink: Stroke[]) {
  return new Promise<string>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => window.inkResult?.(id, ""), 120000);
    pending.set(id, (text) => {
      clearTimeout(timer);
      pending.delete(id);
      if (text) resolve(text);
      else
        reject(
          Error(
            "필기 인식 실패 · 첫 사용 시 인터넷 연결과 한국어 모델 다운로드가 필요합니다.",
          ),
        );
    });
    send("recognize", { id, ink });
  });
}
