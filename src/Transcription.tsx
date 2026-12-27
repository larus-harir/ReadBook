import { useEffect, useRef, useState } from "react";
import { Copy, ScanText, Settings2 } from "lucide-react";
import type { Page, Stroke } from "./data";
import { bounds, type Selection } from "./drawing";
import { paint } from "./Ink";
import {
  compose,
  includesReading,
  selectedInk,
  unreadable,
  type Reading,
} from "./lines";
import { digitalInk, relay, type RelayResponse } from "./tablet";
import { Modal } from "./ui";

function raster(ink: Stroke[]) {
  const { x, y, w, h } = bounds({ ink, photos: [] });
  const scale = Math.min(4, 1750 / Math.max(w, h), 1500 / Math.sqrt(w * h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale) + 32;
  canvas.height = Math.ceil(h * scale) + 32;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(16, 16);
  ctx.scale(scale, scale);
  ctx.translate(-x, -y);
  for (const s of ink) paint(ctx, { ...s, color: "#101418" });
  const image = canvas.toDataURL("image/png");
  if (image.length > 1800000 || image === "data:,")
    throw Error("이미지가 큽니다. 필기 영역을 나눠 선택하세요.");
  return image;
}

type Preview = {
  image: string;
  ink: Stroke[];
  hint: string;
  draft?: string;
  choices?: Reading[];
  usage?: RelayResponse;
};
export function Transcription({
  page,
  box,
  save,
}: {
  page: Page;
  box?: Selection;
  save: (s: string) => void;
}) {
  const [ai, setAI] = useState(false);
  const [host, setHost] = useState("");
  const [magnified, zoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, say] = useState("");
  const [preview, show] = useState<Preview>();
  const latest = useRef(page);
  latest.current = page;
  const controller = useRef(new AbortController());
  const last = useRef<
    { source: Stroke[]; box?: Selection; text: string } | undefined
  >(undefined);
  const online = () => navigator.onLine;
  const [connected, setConnected] = useState(online);
  useEffect(() => {
    const sync = () => setConnected(online());
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      controller.current.abort();
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);
  const scope = box ? "선택 영역" : "전체 필기";
  const reviewing = preview?.draft !== undefined;
  const duplicate =
    !!preview?.draft && includesReading(page.transcript, preview.draft);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    say("");
    try {
      await task();
    } catch (e) {
      say(e instanceof Error ? e.message : "다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  function configure(type: "relayConfig" | "relayStatus") {
    void run(async () => {
      const config = await relay(type);
      setHost(config.host ?? "");
    });
  }
  async function basic(ink: Stroke[]) {
    const { readings, skipped } = await digitalInk(
      ink,
      say,
      controller.current.signal,
    );
    controller.current.signal.throwIfAborted();
    if (!readings.some((r) => r.choices.length))
      throw Error("읽을 수 있는 글자가 없습니다. 한 줄씩 선택해 보세요.");
    const text = compose(readings);
    last.current = { source: page.ink, box, text };
    say(
      skipped
        ? `긴 선·도형으로 추정한 ${skipped}획을 뺐습니다. 원본과 비교하세요.`
        : "",
    );
    return { text, readings, skipped };
  }
  function start() {
    zoom(false);
    void run(async () => {
      const ink = selectedInk(page.ink, box);
      if (ai) {
        const cached = last.current;
        const hint =
          cached?.source === page.ink && cached.box === box ? cached.text : "";
        show({ image: raster(ink), ink, hint: "" });
        if (hint) say("같은 범위의 기본 변환 결과를 함께 보낼 수 있습니다.");
        return;
      }
      const { text, readings, skipped } = await basic(ink);
      if (latest.current.ink !== page.ink)
        throw Error("필기가 바뀌었습니다. 다시 변환해 주세요.");
      if (includesReading(latest.current.transcript, text)) {
        say("이미 옮긴 글에 있는 내용입니다.");
        return;
      }
      if (
        !latest.current.transcript &&
        !skipped &&
        readings.every((r) => r.choices.length === 1)
      ) {
        save(text);
        say("기본 변환을 마쳤습니다. 원본과 비교해 주세요.");
        return;
      }
      show({
        image: raster(ink),
        ink,
        hint: "",
        draft: text,
        choices: readings,
      });
    });
  }
  function submit() {
    if (!preview || reviewing || !host || !connected) return;
    void run(async () => {
      say("AI가 필기를 판독 중입니다…");
      const result = await relay("transcribe", {
        image: preview.image,
        hint: preview.hint,
        host,
      });
      if (typeof result.text !== "string" || !result.text.trim())
        throw Error("판독한 글자가 없습니다.");
      show({ ...preview, draft: result.text, usage: result });
      say("");
    });
  }
  function apply(replace: boolean) {
    const value = preview?.draft?.trim();
    if (!value || duplicate) return;
    if (replace && !confirm("기존 옮긴 글 전체를 이 결과로 바꿀까요?")) return;
    save(replace ? value : [page.transcript, value].filter(Boolean).join("\n"));
    show(undefined);
    say("옮긴 글에 반영했습니다.");
  }
  const feedback = status && (
    <small className="recognitionState" role="status">
      {status}
    </small>
  );
  const usage = preview?.usage;
  return (
    <>
      <div className="method choices">
        <button
          disabled={busy}
          aria-pressed={!ai}
          onClick={() => {
            setAI(false);
            say("");
          }}
        >
          기본 변환
        </button>
        <button
          disabled={busy}
          aria-pressed={ai}
          onClick={() => {
            setAI(true);
            configure("relayStatus");
          }}
        >
          AI 정밀 변환
        </button>
      </div>
      {ai ? (
        <div className="relaySetting">
          <small>
            {!host
              ? "개인 중계 서버를 설정해 주세요."
              : !connected
                ? "오프라인입니다. 기본 변환을 사용할 수 있습니다."
                : host.replace("https://", "")}
          </small>
          <button disabled={busy} onClick={() => configure("relayConfig")}>
            <Settings2 />
            연결 설정
          </button>
        </div>
      ) : (
        <small>
          사진과 형광펜을 제외한 필기를 기기에서 읽습니다. 첫 사용 시 인터넷이
          필요합니다.
        </small>
      )}
      <button
        className="primary"
        disabled={busy || (ai && (!host || !connected))}
        onClick={start}
      >
        <ScanText />
        {ai ? scope + " 전송 전 확인" : scope + " 인식"}
      </button>
      {!preview && feedback}
      <textarea
        aria-label="옮긴 글"
        placeholder="필기를 옮겨 쓰거나 인식한 글을 수정하세요."
        value={page.transcript}
        onChange={(e) => save(e.target.value)}
      />
      <button
        disabled={!page.transcript}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(page.transcript);
            say("복사했습니다.");
          } catch {
            say("텍스트를 직접 선택해 복사해 주세요.");
          }
        }}
      >
        <Copy />
        복사
      </button>
      {preview && (
        <Modal
          busy={busy}
          title={reviewing ? "변환 결과 확인" : scope + " 전송 전 확인"}
          close={() => {
            if (!busy) {
              show(undefined);
              say("");
            }
          }}
        >
          <div className="proof">
            <div className="sourceInk">
              <button
                className="proofZoom"
                aria-label="원본 확대"
                aria-pressed={magnified}
                onClick={() => zoom(!magnified)}
              >
                <img src={preview.image} alt={scope + " 원본"} />
              </button>
            </div>
            <div className="proofText">
              {reviewing ? (
                <>
                  <label>
                    변환 결과 · 직접 교정
                    <textarea
                      aria-label="변환 결과"
                      value={preview.draft}
                      onChange={(e) =>
                        show({ ...preview, draft: e.target.value })
                      }
                    />
                  </label>
                  {preview.draft?.includes(unreadable) && (
                    <small className="unclear">
                      [판독 불가] 부분은 원본을 확인해 주세요.
                    </small>
                  )}
                  {preview.choices &&
                    compose(preview.choices) === preview.draft &&
                    preview.choices.map(
                      ({ choices }, i) =>
                        choices.length > 1 && (
                          <details key={i}>
                            <summary>{i + 1}줄 다른 후보</summary>
                            {choices.map((word) => (
                              <button
                                key={word}
                                aria-pressed={word === choices[0]}
                                onClick={() => {
                                  const lines = preview.choices!.map(
                                    (line, j) =>
                                      i === j
                                        ? {
                                            ...line,
                                            choices: [
                                              word,
                                              ...choices.filter(
                                                (c) => c !== word,
                                              ),
                                            ],
                                          }
                                        : line,
                                  );
                                  show({
                                    ...preview,
                                    choices: lines,
                                    draft: compose(lines),
                                  });
                                }}
                              >
                                {word}
                              </button>
                            ))}
                          </details>
                        ),
                    )}
                  {page.transcript && (
                    <details>
                      <summary>현재 옮긴 글</summary>
                      <p>{page.transcript}</p>
                    </details>
                  )}
                  {duplicate && <small>이미 옮긴 글에 있는 내용입니다.</small>}
                  {usage && (
                    <small>
                      입력 {usage.input ?? "–"} · 출력 {usage.output ?? "–"}{" "}
                      토큰 · 오늘 {usage.remaining ?? "–"}회 남음
                    </small>
                  )}
                </>
              ) : (
                <>
                  <p>
                    필기 이미지{preview.hint ? "와 아래 참고문을" : "를"}{" "}
                    OpenAI에 전송합니다. 사용량에 따라 요금이 발생합니다.
                  </p>
                  <small>중계 서버 · {host.replace("https://", "")}</small>
                  <small>
                    책 정보, 사진, 메모, 기존 옮긴 글은 보내지 않습니다. 이미지
                    안의 글씨는 모두 전송됩니다.
                  </small>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        if (preview.hint) {
                          show({ ...preview, hint: "" });
                          return;
                        }
                        const cache = last.current;
                        const hint =
                          cache?.source === page.ink && cache.box === box
                            ? cache.text
                            : (await basic(preview.ink)).text;
                        if (hint.length > 3000)
                          throw Error(
                            "참고문이 너무 깁니다. 이미지로만 전송하거나 범위를 줄여 주세요.",
                          );
                        show({ ...preview, hint });
                      })
                    }
                  >
                    {preview.hint ? "참고문 제외" : "기본 변환 결과도 포함"}
                  </button>
                  {preview.hint && <p className="hint">{preview.hint}</p>}
                  {!connected && (
                    <small>인터넷에 연결한 후 전송해 주세요.</small>
                  )}
                </>
              )}
              {feedback}
            </div>
          </div>
          <footer>
            {reviewing ? (
              <>
                {page.transcript && (
                  <button
                    className="danger"
                    disabled={duplicate || !preview.draft?.trim()}
                    onClick={() => apply(true)}
                  >
                    전체 교체
                  </button>
                )}
                <button
                  className="primary"
                  disabled={duplicate || !preview.draft?.trim()}
                  onClick={() => apply(false)}
                >
                  {page.transcript ? "끝에 추가" : "옮긴 글에 저장"}
                </button>
              </>
            ) : (
              <button
                className="primary"
                disabled={busy || !connected}
                onClick={submit}
              >
                동의하고 전송
              </button>
            )}
          </footer>
        </Modal>
      )}
    </>
  );
}
