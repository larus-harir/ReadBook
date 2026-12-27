import { useRef, useState, useEffect } from "react";
import {
  ArrowLeft,
  Ellipsis,
  Check,
  CircleAlert,
  Clock3,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Eraser,
  FilePlus2,
  Hand,
  Highlighter,
  ImagePlus,
  Maximize,
  Minimize,
  Minus,
  NotebookPen,
  Pen,
  PenTool,
  Plus,
  Redo2,
  ScanText,
  SquareDashed,
  Undo2,
  X,
  Settings2,
  Copy,
  ClipboardPaste,
  CopyPlus,
  RotateCw,
  Shrink,
  Expand,
  Trash2,
} from "lucide-react";
import { type Book, type Library, type Page, photo, exportPage } from "./data";
import { Btn, Modal, PageList } from "./ui";
import { type Tool, Paper, recognize } from "./Ink";
import {
  type Selection,
  type Drawing,
  withoutSelection,
  transform,
  clamp,
  bounds,
} from "./drawing";
import { resize } from "./navigation";
import { tablet } from "./tablet";
import { Transcription } from "./Transcription";
const tools = [
  ["펜", Pen],
  ["형광펜", Highlighter],
  ["지우개", Eraser],
  ["영역 선택", SquareDashed],
  ["손", Hand],
] as const;
const colors = ["#242d38", "#20599b", "#b83239", "#16785e", "#ffcd36"];
const panels = ["메모", "옮긴 글", "참고", "페이지"] as const;
type Panel = (typeof panels)[number];
function usePreference<T>(
  key: string,
  initial: T,
  valid: (value: T) => boolean,
) {
  const [value, set] = useState<T>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("ink." + key) ?? "null");
      if (tablet && typeof saved === typeof initial && valid(saved))
        return saved as T;
    } catch {}
    return initial;
  });
  useEffect(() => {
    if (tablet) localStorage.setItem("ink." + key, JSON.stringify(value));
  }, [key, value]);
  return [value, set] as const;
}
type Props = {
  clipboard: React.MutableRefObject<Drawing | undefined>;
  page: Page;
  book: Book;
  data: Library;
  back: () => void;
  update: (patch: Partial<Page>) => void;
  open: (p: Page) => void;
  add: (again: boolean) => void;
  remove: () => void;
  edit: () => void;
  status: string;
  cloud: string;
};
export function Studio({
  page: p,
  clipboard,
  book: b,
  data,
  back,
  update,
  open,
  add,
  remove,
  edit,
  status,
  cloud,
}: Props) {
  const [lastPen, remember] = usePreference<Tool>(
    "tool",
    "펜",
    (v) => v === "펜" || v === "형광펜",
  );
  const [tool, setTool] = useState<Tool>(lastPen);
  const [partial, setPartial] = usePreference<boolean>(
    "partial",
    false,
    () => true,
  );
  const [diameter, setDiameter] = usePreference<number>(
    "diameter",
    24,
    (v) => v >= 6 && v <= 90,
  );
  const eraser = tool === "지우개";
  const desk = useRef<HTMLDivElement>(null);
  const [copied, showCopy] = useState(false);
  const [penOnly, setPen] = useState(
    localStorage.pen == null ? !!window.Tablet : localStorage.pen === "true",
  );
  const [pen, setColor] = usePreference("color", colors[0], (v) =>
      colors.includes(v),
    ),
    [highlight, setHighlight] = usePreference("highlight", colors[4], (v) =>
      colors.includes(v),
    );
  const [size, setSize] = usePreference<number>(
      "size",
      3,
      (v) => v >= 1 && v <= 12,
    ),
    [thick, setThick] = usePreference<number>(
      "thick",
      22,
      (v) => v >= 8 && v <= 45,
    );
  const marker = tool === "형광펜",
    color = marker ? highlight : pen,
    width = marker ? thick : size;
  const [panel, show] = useState<Panel | undefined>(
    !window.Tablet && p.transcript
      ? "옮긴 글"
      : !window.Tablet && (window.innerWidth >= 1100 || p.memo)
        ? "메모"
        : undefined,
  );
  const [focus, setFocus] = useState(false);
  const [box, setBox] = useState<Selection>();
  const [zoom, setZoom] = useState(100);
  const [modal, setModal] = useState("");
  const [processing, process] = useState(false);

  const [message, say] = useState("");
  const [reference, refer] = useState<Page>();
  const [query, search] = useState("");
  const image = useRef<HTMLInputElement>(null);
  const past = useRef<Drawing[]>([]),
    future = useRef<Drawing[]>([]);
  const snapshot = () => ({ ink: p.ink, photos: p.photos });
  function commit(d: Drawing) {
    past.current = [...past.current.slice(-59), snapshot()];
    future.current = [];
    update(d);
  }
  function adjust(
    scale = 1,
    rotate = false,
    copy = false,
    source = box?.group,
  ) {
    if (!source) return;
    const delta = copy ? 30 : 0;
    const result = transform(p, source, delta, delta, scale, rotate, copy);
    commit(result.drawing);
    setBox(result.box);
    showCopy(false);
  }
  function magnify(value: number) {
    const area = desk.current!;
    const r = area.getBoundingClientRect();
    const scale = clamp(value, 60, 300);
    resize(area, scale, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    setZoom(scale);
    area.dispatchEvent(new Event("geometry"));
  }
  function undo(redo = false) {
    const a = redo ? future : past,
      other = redo ? past : future;
    if (!a.current.length) return;
    other.current.push(snapshot());
    update(a.current.pop()!);
    setBox(undefined);
  }
  const pages = data.pages
    .filter((v) => v.book === b.id)
    .sort((a, b) => a.created - b.created);
  const index = pages.indexOf(p);
  const refs =
    panel !== "참고"
      ? []
      : data.pages
          .filter(
            (v) =>
              v.id !== p.id &&
              [
                v.title,
                v.tags,
                v.memo,
                v.transcript,
                data.books.find((b) => b.id === v.book)?.title,
              ]
                .join(" ")
                .toLowerCase()
                .includes(query.toLowerCase()),
          )
          .sort((a, b) => b.updated - a.updated);
  const latest = useRef(p);
  latest.current = p;
  const pending = useRef(false);
  async function scan() {
    show("옮긴 글");
    process(true);
    say("");
    try {
      const result = await recognize(p, box);
      if (result) {
        update({
          transcript: [latest.current.transcript, result]
            .filter(Boolean)
            .join("\n"),
        });
        say("인식 결과를 추가했습니다.");
      } else say("글자를 읽지 못했습니다. 원본을 보고 직접 입력해 주세요.");
    } catch (e) {
      say(
        e instanceof Error && e.message.includes("필기")
          ? e.message
          : tablet
            ? "필기를 인식할 수 없습니다. 처음 사용할 때는 인터넷에 연결해 주세요."
            : "인식기를 시작하지 못했습니다. 오프라인 설치 상태를 확인하세요.",
      );
    } finally {
      process(false);
    }
  }
  const close = () => setModal("");
  function toggle(k: Panel) {
    setFocus(false);
    show(panel === k && !focus ? undefined : k);
  }
  function info(key: "title" | "chapter" | "tags", label: string) {
    return (
      <label>
        {label}
        <input
          value={p[key]}
          onChange={(e) => update({ [key]: e.target.value })}
        />
      </label>
    );
  }
  const previousPage = (
    <Btn
      label="이전 페이지"
      disabled={!index}
      onClick={() => open(pages[index - 1])}
    >
      <ChevronLeft />
    </Btn>
  );
  const nextPage = (
    <Btn
      label="다음 페이지"
      disabled={index === pages.length - 1}
      onClick={() => open(pages[index + 1])}
    >
      <ChevronRight />
    </Btn>
  );
  const paperMenu = (
    <select
      aria-label="노트 배경"
      value={p.paper}
      onChange={(e) => update({ paper: e.target.value as Page["paper"] })}
    >
      {["줄", "모눈", "무지"].map((s) => (
        <option key={s} value={s}>
          {s} 노트
        </option>
      ))}
    </select>
  );
  const zoomButtons = (
    <>
      {" "}
      <Btn
        label="축소"
        disabled={zoom <= 60}
        onClick={() => magnify(zoom - 20)}
      >
        <Minus />
      </Btn>
      <button
        className="zoomLevel"
        title="100%로 돌아가기"
        onClick={() => magnify(100)}
      >
        {zoom}%
      </button>
      <Btn
        label="확대"
        disabled={zoom >= 300}
        onClick={() => magnify(zoom + 20)}
      >
        <Plus />
      </Btn>
    </>
  );
  const SaveIcon =
    status === "저장됨" ? Check : status === "저장 중" ? Clock3 : CircleAlert;
  return (
    <div
      className={"studio" + (tablet ? " tablet" : "") + (focus ? " focus" : "")}
    >
      <header className="studioHead">
        <Btn label="뒤로" onClick={back}>
          <ArrowLeft />
        </Btn>
        <button className="bookTitle" onClick={edit}>
          {b.title}
        </button>
        <Btn label="기록 정보" onClick={() => setModal("기록 정보")}>
          <Settings2 />
          {p.position ? p.position + "쪽" : "쪽수"}
        </Btn>
        <small
          className="saved"
          data-error={status === "저장 실패"}
          aria-label={status}
        >
          {tablet && <SaveIcon />}
          <span>{status}</span>
        </small>
        {localStorage.readbookConnection && (
          <small className="syncState">{cloud}</small>
        )}
        <div className="pageNav">
          {tablet && previousPage}
          <Btn
            label="페이지 목록"
            aria-pressed={tablet ? panel === "페이지" : undefined}
            onClick={() => toggle("페이지")}
          >
            {!tablet && <BookOpen />}
            {index + 1} / {pages.length}
          </Btn>
          {tablet && nextPage}
          <Btn label="페이지 추가" onClick={() => add(false)}>
            <FilePlus2 />
          </Btn>
        </div>
        {!tablet && (
          <Btn label="내보내기" onClick={() => setModal("내보내기")}>
            <Download />
          </Btn>
        )}
        {tablet && (
          <Btn label="사진 삽입" onClick={() => image.current?.click()}>
            <ImagePlus />
          </Btn>
        )}
        <Btn
          label="메모 열기"
          aria-pressed={tablet ? panel === "메모" : undefined}
          onClick={() => toggle("메모")}
        >
          <NotebookPen />
          {tablet && <span>메모</span>}
        </Btn>
        {tablet && (
          <>
            <Btn
              label="텍스트 변환"
              aria-pressed={panel === "옮긴 글"}
              onClick={() => toggle("옮긴 글")}
            >
              <ScanText />
              <span>텍스트 변환</span>
            </Btn>
            <Btn label="노트 옵션" onClick={() => setModal("노트 옵션")}>
              <Ellipsis />
            </Btn>
          </>
        )}
      </header>
      <div className="toolbar" role="toolbar" aria-label="필기 도구">
        {tools.map(([t, Icon]) => (
          <Btn
            key={t}
            className="tool"
            label={t}
            aria-pressed={tool === t}
            onClick={() => {
              setTool(t);
              if (t === "펜" || t === "형광펜") remember(t);
              showCopy(false);
              setBox(undefined);
            }}
          >
            <Icon />
          </Btn>
        ))}
        <i />
        {tablet && eraser ? (
          <div className="palette">
            {[false, true].map((part) => (
              <Btn
                key={String(part)}
                label={part ? "부분 지우개" : "획 지우개"}
                aria-pressed={partial === part}
                onClick={() => setPartial(part)}
              >
                {part ? "부분" : "획"}
              </Btn>
            ))}
            <input
              type="range"
              aria-label="지우개 크기"
              min={6}
              max={90}
              value={diameter}
              onChange={(e) => setDiameter(+e.target.value)}
            />
            <output>{diameter}</output>
          </div>
        ) : tablet && tool === "영역 선택" ? (
          <div className="palette selectionTools">
            <Btn
              label="붙여넣기"
              disabled={!clipboard.current}
              onClick={() => adjust(1, false, true, clipboard.current)}
            >
              <ClipboardPaste />
              붙여넣기
            </Btn>
            {copied && <small role="status">복사됨</small>}
          </div>
        ) : (
          <div className="palette">
            {colors.map((c) => (
              <Btn
                key={c}
                label={"색상 " + c}
                className="swatch"
                aria-pressed={color === c}
                onClick={() => {
                  (marker ? setHighlight : setColor)(c);
                  if (!marker) {
                    setTool("펜");
                    remember("펜");
                  }
                  setBox(undefined);
                }}
              >
                <span style={{ background: c }}>
                  {tablet && color === c && (
                    <Check
                      style={{ color: c === colors[4] ? "#253449" : "white" }}
                    />
                  )}
                </span>
              </Btn>
            ))}
            <input
              type="range"
              aria-label="굵기"
              min={marker ? 8 : 1}
              max={marker ? 45 : 12}
              value={width}
              onChange={(e) => (marker ? setThick : setSize)(+e.target.value)}
            />
            {tablet && <output>{width}</output>}
          </div>
        )}
        <i />
        <Btn
          label="실행 취소"
          disabled={!past.current.length}
          onClick={() => undo()}
        >
          <Undo2 />
        </Btn>
        <Btn
          label="다시 실행"
          disabled={!future.current.length}
          onClick={() => undo(true)}
        >
          <Redo2 />
        </Btn>
        {tablet ? (
          <>
            <i />
            <div className="zoomGroup">{zoomButtons}</div>
            <i />
          </>
        ) : (
          <Btn label="사진 삽입" onClick={() => image.current?.click()}>
            <ImagePlus />
          </Btn>
        )}
        <input
          ref={image}
          type="file"
          hidden
          accept="image/*"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file || pending.current) return;
            pending.current = true;
            try {
              const { src, ratio } = await photo(file);
              if (p !== latest.current)
                return alert("노트가 바뀌었습니다. 사진을 다시 선택해 주세요.");
              const w = Math.min(420, 650 / ratio),
                h = w * ratio;
              const item = { src, w, h, x: 60, y: 80 };
              commit({ ink: p.ink, photos: [...p.photos, item] });
              setTool("영역 선택");
              setBox(bounds({ ink: [], photos: [item] }));
            } catch {
              alert("사진을 불러오지 못했습니다.");
            } finally {
              pending.current = false;
            }
          }}
        />
        <Btn
          label="펜 전용"
          aria-pressed={penOnly}
          onClick={() => {
            localStorage.pen = String(!penOnly);
            setPen(!penOnly);
          }}
        >
          <PenTool />
          <span>펜 전용</span>
        </Btn>
        <Btn
          label="집중 모드"
          aria-pressed={focus}
          onClick={() => setFocus(!focus)}
        >
          {focus ? <Minimize /> : <Maximize />}
        </Btn>
      </div>
      <div className="work">
        <div className="writingArea">
          {tablet && box?.group && (
            <div
              className="selectionActions"
              role="group"
              aria-label="선택 편집"
            >
              <Btn
                label="선택 축소"
                disabled={Math.max(box.w, box.h) < 8}
                onClick={() => adjust(0.8)}
              >
                <Shrink />
                <span>축소</span>
              </Btn>
              <Btn label="선택 확대" onClick={() => adjust(1.25)}>
                <Expand />
                <span>확대</span>
              </Btn>
              <Btn label="오른쪽으로 90도 회전" onClick={() => adjust(1, true)}>
                <RotateCw />
                <span>회전</span>
              </Btn>
              <Btn
                label="선택 복사"
                onClick={() => {
                  clipboard.current = box.group;
                  showCopy(true);
                }}
              >
                <Copy />
                <span>복사</span>
              </Btn>
              <Btn label="복제" onClick={() => adjust(1, false, true)}>
                <CopyPlus />
                <span>복제</span>
              </Btn>
              <Btn
                label="선택 삭제"
                onClick={() => {
                  commit(withoutSelection(p, box));
                  setBox(undefined);
                }}
              >
                <Trash2 />
                <span>삭제</span>
              </Btn>
              <Btn label="선택 해제" onClick={() => setBox(undefined)}>
                <X />
                <span>해제</span>
              </Btn>
            </div>
          )}
          <div className="desk" ref={desk}>
            <div
              className="sheet"
              style={{ width: zoom + "%", maxWidth: zoom * 9 }}
            >
              <Paper
                active
                rubber={tablet ? { partial, diameter } : undefined}
                onZoom={tablet ? setZoom : undefined}
                page={p}
                {...{ box, setBox, commit, tool, color, width, penOnly }}
              />
            </div>
          </div>
        </div>
        {!focus && panel && (
          <aside>
            <nav>
              {panels.map((k) => (
                <button
                  key={k}
                  aria-pressed={panel === k}
                  onClick={() => show(k)}
                >
                  {k}
                </button>
              ))}
              <Btn label="패널 닫기" onClick={() => show(undefined)}>
                <X />
              </Btn>
            </nav>
            {!window.Tablet && (
              <button
                className="organize"
                aria-pressed={!!p.organized}
                onClick={() => update({ organized: !p.organized })}
              >
                {p.organized ? "✓ 정리 완료" : "정리 완료로 표시"}
              </button>
            )}
            {panel === "메모" && (
              <>
                <input
                  className="noteTitle"
                  aria-label="기록 제목"
                  placeholder="기록 제목"
                  value={p.title}
                  onChange={(e) => update({ title: e.target.value })}
                />
                <textarea
                  aria-label="텍스트 메모"
                  placeholder="읽으며 떠오른 생각을 적어 보세요."
                  value={p.memo}
                  onChange={(e) => update({ memo: e.target.value })}
                />
                <button className="muted" onClick={() => setModal("기록 정보")}>
                  {p.kind} · {p.tags || "태그 추가"}
                </button>
              </>
            )}
            {panel === "옮긴 글" && tablet && (
              <Transcription
                page={p}
                box={box}
                save={(transcript) => update({ transcript })}
              />
            )}
            {panel === "옮긴 글" && !tablet && (
              <>
                <p>기기에서 한국어를 인식합니다. 흘림체는 정확도가 낮습니다.</p>
                <button
                  className="primary"
                  disabled={processing}
                  onClick={scan}
                >
                  <ScanText />
                  {processing
                    ? "인식 중…"
                    : box
                      ? "선택 영역 인식"
                      : "전체 필기 인식"}
                </button>
                <small role="status" className="recognitionState">
                  {message}
                </small>
                <textarea
                  aria-label="옮긴 글"
                  value={p.transcript}
                  placeholder="필기를 옮겨 쓰거나 인식한 글을 수정하세요."
                  onChange={(e) => update({ transcript: e.target.value })}
                />
                <button
                  disabled={!p.transcript}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(p.transcript);
                      say("복사했습니다.");
                    } catch {
                      say("텍스트를 직접 선택해 복사해 주세요.");
                    }
                  }}
                >
                  <Copy />
                  복사
                </button>
              </>
            )}
            {panel === "페이지" && (
              <>
                {tablet ? (
                  <div className="records pageRows">
                    {pages.map((item, i) => (
                      <button
                        key={item.id}
                        aria-current={item === p ? "page" : undefined}
                        onClick={() => {
                          show(undefined);
                          open(item);
                        }}
                      >
                        <span>{i + 1}</span>
                        <div className="grow">
                          <strong>
                            {item.title ||
                              item.memo ||
                              item.transcript ||
                              item.chapter ||
                              "노트 " + (i + 1)}
                          </strong>
                          <small>
                            {item.round}회차
                            {item.position
                              ? " · " + item.position + "쪽"
                              : ""}{" "}
                            ·{" "}
                            {item.readDate ??
                              new Date(item.created).toLocaleDateString(
                                "sv-SE",
                              )}
                          </small>
                        </div>
                        {item === p && <Check />}
                      </button>
                    ))}
                  </div>
                ) : (
                  <>
                    <button onClick={() => add(false)}>
                      <Plus />새 페이지
                    </button>
                    <PageList
                      pages={[...pages].reverse()}
                      data={data}
                      open={open}
                    />
                  </>
                )}
                <button onClick={() => add(true)}>새 회차 시작</button>
              </>
            )}
            {panel === "참고" && (
              <>
                <input
                  type="search"
                  placeholder="다른 책과 기록 검색"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {reference ? (
                  <div className="reference">
                    <button onClick={() => refer(undefined)}>
                      <ChevronLeft />
                      다른 기록 보기
                    </button>
                    <h3>{reference.title || reference.kind}</h3>
                    <Paper page={reference} />
                    <p>{reference.transcript}</p>
                    <p>{reference.memo}</p>
                  </div>
                ) : (
                  <PageList pages={refs} data={data} open={refer} />
                )}
                <textarea
                  aria-label="참고하며 글쓰기"
                  value={p.memo}
                  placeholder="이 페이지의 메모에 이어 쓰기"
                  onChange={(e) => update({ memo: e.target.value })}
                />
              </>
            )}
          </aside>
        )}
      </div>
      {!tablet && (
        <footer className="studioFoot">
          {previousPage}
          {nextPage}
          {paperMenu}{" "}
          {!tablet && box?.group && (
            <Btn
              label="선택 삭제"
              onClick={() => {
                commit(withoutSelection(p, box));
                setBox(undefined);
              }}
            >
              <Trash2 />
              선택 삭제
            </Btn>
          )}
          <Btn
            label="축소"
            disabled={zoom <= 60}
            onClick={() => magnify(zoom - 20)}
          >
            <Minus />
          </Btn>
          <button onClick={() => magnify(100)}>{zoom}%</button>
          <Btn
            label="확대"
            disabled={zoom >= 300}
            onClick={() => magnify(zoom + 20)}
          >
            <Plus />
          </Btn>
          <Btn
            label="텍스트 변환"
            onClick={() => {
              setFocus(false);
              show("옮긴 글");
            }}
          >
            <ScanText />
            텍스트 변환
          </Btn>
        </footer>
      )}
      {modal === "노트 옵션" && (
        <Modal title={modal} close={close}>
          <label>노트 배경{paperMenu}</label>
          <Btn
            label="책 정보"
            onClick={() => {
              close();
              edit();
            }}
          >
            <BookOpen />책 정보
          </Btn>
          <Btn label="내보내기" onClick={() => setModal("내보내기")}>
            <Download />
            메모와 옮긴 글 내보내기
          </Btn>
        </Modal>
      )}
      {modal === "기록 정보" && (
        <Modal title={modal} close={close}>
          <p>
            {p.round}회차 · {new Date(p.created).toLocaleString("ko-KR")} 작성
            {tablet && p.updated !== p.created && (
              <>
                <br />
                {new Date(p.updated).toLocaleString("ko-KR")} 수정
              </>
            )}
          </p>
          {info("title", "기록 제목")}
          <label>
            독서 날짜
            <input
              type="date"
              value={
                p.readDate ?? new Date(p.created).toLocaleDateString("sv-SE")
              }
              onChange={(e) => update({ readDate: e.target.value })}
            />
          </label>
          <div className="fields">
            <label>
              책 쪽수
              <input
                type="number"
                min={0}
                value={p.position || ""}
                onChange={(e) =>
                  update({ position: Math.max(0, Math.floor(+e.target.value)) })
                }
              />
            </label>
            {info("chapter", "장 제목")}
          </div>
          <label>
            기록 유형
            <select
              value={p.kind}
              onChange={(e) => update({ kind: e.target.value })}
            >
              {[
                "자유 메모",
                "인상 깊은 문장",
                "저자의 주장",
                "나의 해석",
                "의문점",
                "반론",
                "글쓰기",
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {info("tags", "태그")}
          <footer>
            <Btn className="danger" label="페이지 삭제" onClick={remove}>
              <Trash2 />
              페이지 삭제
            </Btn>
            <button className="primary" onClick={close}>
              완료
            </button>
          </footer>
        </Modal>
      )}
      {modal === "내보내기" && (
        <Modal title={modal} close={close}>
          <p>
            현재 페이지의 메모와 옮긴 글을 저장합니다.{" "}
            {!window.Tablet && "필기와 사진은 인쇄에서 PDF로 저장하세요."}
          </p>
          <footer>
            <button onClick={() => exportPage(b, p, true)}>Markdown</button>
            <button onClick={() => exportPage(b, p, false)}>텍스트</button>
            {!window.Tablet && (
              <button
                className="primary"
                onClick={() => {
                  close();
                  setTimeout(() => window.print(), 100);
                }}
              >
                인쇄 / PDF
              </button>
            )}
          </footer>
        </Modal>
      )}
      {!tablet && (
        <div className="print">
          <h1>
            {b.title} · {p.title}
          </h1>
          {p.chapter} {p.position || ""}
          <Paper page={p} />
          <p>{p.transcript}</p>
          <p>{p.memo}</p>
        </div>
      )}
    </div>
  );
}
