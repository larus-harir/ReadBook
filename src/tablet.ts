import { useLayoutEffect, useRef } from "react";
import type { Stroke } from "./data";
import type { Rubber } from "./drawing";

export type PenPacket = Stroke & {
  id: number;
  page: string;
  erase?: "preview" | "end" | "cancel";
  partial?: boolean;
  diameter?: number;
};
declare global {
  interface Window {
    Tablet?: { postMessage: (s: string) => void };
    receiveInk?: (s: PenPacket) => void;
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
  options: Rubber & {
    size: number;
    color: string;
    marker: boolean;
    eraser: boolean;
    navigate: boolean;
  },
  append: (packet: PenPacket) => void,
) {
  const handler = useRef(append),
    config = useRef(options);
  const notify = useRef<() => void>(() => {});
  handler.current = append;
  config.current = options;
  useLayoutEffect(() => {
    if (!tablet || !enabled || !layer.current) return;
    const el = layer.current;
    const scroll = el.closest(".desk")!;
    let last = "",
      frame = 0;
    function sync() {
      const r = el.getBoundingClientRect(),
        d = scroll.getBoundingClientRect();
      const sheet =
        document.querySelector("dialog[open]") || !r.width
          ? null
          : {
              ...config.current,
              page,
              viewport: innerWidth,
              x: r.x,
              y: r.y,
              width: r.width,
              left: Math.max(r.left, d.left),
              right: Math.min(r.right, d.right),
              top: Math.max(r.top, d.top),
              bottom: Math.min(r.bottom, d.bottom),
            };
      const raw = JSON.stringify({ type: "bounds", sheet });
      if (raw !== last) window.Tablet!.postMessage(raw);
      last = raw;
    }
    function schedule() {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          sync();
        });
    }
    notify.current = sync;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    observer.observe(scroll);
    // Dialogs can be mounted either inside Studio or alongside it.
    // Observe only open state and removed dialogs, not toolbar mutations.
    const dialogs = new MutationObserver((events) => {
      if (
        events.some(
          (e) =>
            e.target instanceof HTMLDialogElement ||
            Array.from(e.removedNodes).some(
              (node) => node instanceof HTMLDialogElement,
            ),
        )
      )
        sync();
    });
    dialogs.observe(document.getElementById("root")!, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    scroll.addEventListener("scroll", schedule);
    scroll.addEventListener("geometry", sync);
    window.addEventListener("resize", schedule);
    window.receiveInk = (packet) => {
      if (page === packet.page) handler.current(packet);
      if (!packet.erase)
        requestAnimationFrame(() => send("painted", { id: packet.id }));
    };
    sync();
    return () => {
      delete window.receiveInk;
      notify.current = () => {};
      cancelAnimationFrame(frame);
      observer.disconnect();
      dialogs.disconnect();
      scroll.removeEventListener("scroll", schedule);
      scroll.removeEventListener("geometry", sync);
      window.removeEventListener("resize", schedule);
      send("bounds", { sheet: null });
    };
  }, [enabled, page]);
  const { size, color, marker, eraser, navigate, diameter, partial } = options;
  useLayoutEffect(
    () => notify.current(),
    [size, color, marker, eraser, navigate, diameter, partial],
  );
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
