import { useLayoutEffect, useRef } from "react";
import type { Stroke } from "./data";
import { splitLines, type InkLine, type Reading } from "./lines";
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
    inkResult?: (id: number, words: string[] | string, error?: string) => void;
    relayResult?: (id: number, data: RelayResponse) => void;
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
// Random start separates delayed native responses from a prior WebView load.
let sequence = crypto.getRandomValues(new Uint32Array(1))[0] >>> 2;
const pending = new Map<number, (words: string[], error?: string) => void>();
window.inkResult = (id, words, error) =>
  pending.get(id)?.(Array.isArray(words) ? words : words ? [words] : [], error);
function readLine(line: InkLine, before: string) {
  return new Promise<string[]>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(
      () => window.inkResult?.(id, [], "timeout"),
      120000,
    );
    pending.set(id, (words, error) => {
      clearTimeout(timer);
      pending.delete(id);
      if (error)
        reject(
          Error(
            error === "model"
              ? "한국어 필기 모델을 준비할 수 없습니다. 처음에는 인터넷에 연결해 주세요."
              : error === "timeout"
                ? "인식 시간이 초과됐습니다. 범위를 줄여 다시 시도하세요."
                : "필기 인식에 실패했습니다. 영역을 다시 선택해 주세요.",
          ),
        );
      else resolve(words.map((s) => s.trim()).filter(Boolean));
    });
    send("recognize", { id, ...line, before });
  });
}
export async function digitalInk(
  ink: Stroke[],
  progress: (s: string) => void,
  signal: AbortSignal,
) {
  const { lines, skipped } = splitLines(ink);
  const readings: Reading[] = [];
  let before = "";
  for (const line of lines) {
    signal.throwIfAborted();
    if (line.paragraph) before = "";
    progress(`${readings.length + 1} / ${lines.length}줄 인식 중…`);
    const choices = await readLine(line, before);
    readings.push({ choices, paragraph: line.paragraph });
    before = choices.length ? (before + choices[0] + " ").slice(-20) : "";
  }
  return { readings, skipped };
}
export type RelayResponse = {
  host?: string;
  error?: number;
  text?: string;
  input?: number;
  output?: number;
  remaining?: number;
};
const replies = new Map<number, (data: RelayResponse) => void>();
window.relayResult = (id, data) => replies.get(id)?.(data);
export function relay(
  type: "relayConfig" | "relayStatus" | "transcribe",
  body: object = {},
) {
  return new Promise<RelayResponse>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(
      () => window.relayResult?.(id, { error: 504 }),
      type === "relayConfig" ? 600000 : type === "relayStatus" ? 5000 : 90000,
    );
    replies.set(id, (data) => {
      clearTimeout(timer);
      replies.delete(id);
      const errors: Record<number, string> = {
        401: "접속 코드를 확인하고 다시 설정하세요.",
        413: "전송할 필기가 많습니다. 더 작은 영역을 선택하세요.",
        429: "호출 한도에 도달했거나 변환 중입니다. 잠시 후 또는 다음 날 시도하세요.",
        502: "AI 응답을 완료하지 못했습니다. 서버의 API 설정과 사용 한도를 확인하세요.",
        503: "중계 서버에 연결할 수 없습니다. 인터넷 연결과 서버 설정을 확인하세요.",
        504: "응답 시간이 초과됐습니다. 서버에서 이미 처리했을 수 있습니다.",
      };
      if (data.error)
        reject(
          Error(
            errors[data.error] ??
              "변환 요청을 처리할 수 없습니다. 중계 서버를 확인하세요.",
          ),
        );
      else resolve(data);
    });
    send(type, { ...body, id });
  });
}
