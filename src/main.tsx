import { CloudSettings, useCloud, type Snapshot } from "./sync";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Moon,
  Sun,
  Search,
  Settings,
  LibraryBig,
  NotebookTabs,
  Download,
  Upload,
} from "lucide-react";
import {
  backup,
  merge,
  blankBook,
  blankPage,
  load,
  persist,
  schema,
  today,
  type Book,
  type Page,
  type Library,
} from "./data";
import { Archive, Shelf, Btn, Modal, BookForm } from "./ui";
import type { Drawing } from "./drawing";
import { Studio } from "./Studio";
import "./style.css";
import "./tablet.css";
import { tablet } from "./tablet";
if (tablet) document.documentElement.classList.add("android");

const brand = document.title;
const root = createRoot(document.getElementById("root")!);
if (!window.Tablet && import.meta.env.PROD && "serviceWorker" in navigator)
  navigator.serviceWorker
    .register("./sw.js")
    .catch(() => console.warn("오프라인 설치 실패"));
load()
  .then((initial) => root.render(<App initial={initial} />))
  .catch(() =>
    root.render(
      <main>
        서재를 읽을 수 없습니다.{" "}
        {tablet
          ? "기기의 저장 공간을 확인해 주세요."
          : "브라우저 저장 공간 권한과 사이트 주소를 확인해 주세요."}{" "}
        기존 데이터는 지우지 마세요.
      </main>,
    ),
  );
function App({ initial }: { initial: Library }) {
  const [data, set] = useState(initial);
  const [view, go] = useState("나의 서재");
  const [archiveBook, filterBook] = useState("");
  const [archiveQuery, setArchiveQuery] = useState("");
  function navigate(dest: string, id = "") {
    filterBook(id);
    setArchiveQuery("");
    go(dest);
    if (dest === "검색")
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>(".find input")?.focus(),
      );
  }
  const [active, select] = useState("");
  const [form, edit] = useState<Book>();
  const [sync, setSync] = useState(true);
  const [offline, ready] = useState(false);
  const [settings, configure] = useState(false);
  const [dark, theme] = useState(localStorage.theme === "dark");
  const [status, report] = useState("저장됨");
  const [failure, fail] = useState("");
  const latest = useRef(initial);
  const saved = useRef<Library>(initial);
  const writing = useRef(false);
  const page = data.pages.find((p) => p.id === active);
  const book = data.books.find((b) => b.id === page?.book);
  const books = [...data.books].sort((a, b) => b.updated - a.updated);
  useEffect(() => {
    if (!window.Tablet && import.meta.env.PROD && "serviceWorker" in navigator)
      navigator.serviceWorker.ready.then(() => ready(true));
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (writing.current || latest.current !== saved.current || failure) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const back = () => select("");
    window.addEventListener("beforeunload", guard);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("popstate", back);
    };
  }, [failure]);
  const snapshots = useRef(new WeakMap<Library, Snapshot>());
  const cloud = useCloud(
    data,
    () => !writing.current && !failure && latest.current === data && !form,
    (snapshot) => {
      snapshots.current.set(snapshot.library, snapshot);
      theme(snapshot.theme === "dark");
      change(snapshot.library);
    },
    dark,
  );
  async function flush() {
    if (writing.current) return;
    writing.current = true;
    report("저장 중");
    try {
      while (saved.current !== latest.current) {
        const current = latest.current;
        await persist(saved.current, current, snapshots.current.get(current));
        saved.current = current;
      }
      report("저장됨");
      fail("");
    } catch (err) {
      fail(
        err instanceof Error && err.message.includes("다른 창")
          ? err.message
          : "저장 실패 · 저장 공간과 권한을 확인하세요. 닫기 전에 백업하세요.",
      );
      report("저장 실패");
    } finally {
      writing.current = false;
    }
  }
  function change(next: Library) {
    latest.current = next;
    set(next);
    void flush();
  }
  function updateBook(b: Book, p?: Page) {
    const d = latest.current;
    change({
      ...d,
      books: [
        b,
        ...d.books.filter(
          (item) => item.id !== b.id && (!item.sample || b.sample),
        ),
      ],
      pages: p ? [p, ...d.pages.filter((item) => item.id !== p.id)] : d.pages,
    });
  }
  function enter(p: Page) {
    if (!active) history.pushState({}, "", "#note");
    select(p.id);
  }
  function start(b: Book, again = false) {
    if (again && !confirm("이전 기록을 보존하고 새 회차를 시작할까요?")) return;
    const next: Book = {
      ...b,
      updated: Date.now(),
      round: b.round + Number(again),
      status: again || b.status === "읽을 예정" ? "읽는 중" : b.status,
      position: again ? 0 : b.position,
      started: again || !b.started ? today() : b.started,
      finished: again ? "" : b.finished,
      sample: false,
    };
    const p = blankPage(next);
    updateBook({ ...next, last: p.id }, p);
    enter(p);
  }
  function resume(b: Book) {
    const last =
      data.pages.find((p) => p.id === b.last && p.book === b.id) ??
      data.pages
        .filter((p) => p.book === b.id && p.round === b.round)
        .sort((a, b) => b.updated - a.updated)[0];
    if (last) enter(last);
    else start(b);
  }
  function patch(part: Partial<Page>) {
    const d = latest.current;
    const p = d.pages.find((item) => item.id === active);
    if (!p || active !== currentId.current) return;
    const b = d.books.find((item) => item.id === p.book)!;
    const updated = Date.now();
    const activity = p.activity?.slice() ?? [
      { start: p.created, end: p.updated },
    ];
    const recent = activity.at(-1);
    if (recent && updated - recent.end < 30 * 60 * 1000)
      activity[activity.length - 1] = { ...recent, end: updated };
    else activity.push({ start: updated, end: updated });
    const next = { ...p, ...part, updated, activity };
    updateBook(
      {
        ...b,
        updated: next.updated,
        ...(b.round === p.round
          ? { last: p.id, position: part.position ?? b.position }
          : {}),
      },
      next,
    );
  }
  const currentId = useRef(active);
  currentId.current = active;
  function discard() {
    if (!page || !confirm("이 페이지의 필기와 메모를 삭제할까요?")) return;
    change({ ...data, pages: data.pages.filter((p) => p !== page) });
    history.back();
  }
  const add = () => {
    edit(blankBook());
    navigator.storage?.persist?.().catch(() => {});
  };
  const existing = form && data.books.some((b) => b.id === form.id);
  const clipboard = useRef<Drawing | undefined>(undefined);
  return (
    <>
      {failure && (
        <div className="error">
          {failure}
          <button onClick={() => backup(data)}>백업</button>
          <button onClick={flush}>다시 시도</button>
        </div>
      )}
      {page && book ? (
        <Studio
          key={page.id}
          clipboard={clipboard}
          page={page}
          book={book}
          data={data}
          back={() => history.back()}
          update={patch}
          open={enter}
          add={(again) => start(book, again)}
          remove={discard}
          edit={() => edit(book)}
          status={status}
          cloud={cloud.status}
        />
      ) : (
        <>
          <div className="top">
            <div className="wrap">
              <button className="logo" onClick={() => go("나의 서재")}>
                <svg
                  width="36"
                  height="36"
                  viewBox="0 0 40 40"
                  fill="currentColor"
                >
                  <path d="M2 8Q10 7 18.5 13V35Q10 29 2 30ZM38 8Q30 7 21.5 13V35Q30 29 38 30Z" />
                  <path
                    d="M27 5L33 3V21L30 18L27 22Z"
                    fill={tablet ? "#ff7f50" : "#d28b52"}
                  />
                </svg>
                {brand}
              </button>
              <nav>
                {["나의 서재", "독서 기록"].map((k, i) => (
                  <button
                    key={k}
                    aria-pressed={
                      view === k || (tablet && i === 1 && view === "검색")
                    }
                    onClick={() => navigate(k)}
                  >
                    {i ? <NotebookTabs /> : <LibraryBig />}
                    {k}
                  </button>
                ))}
              </nav>
              <div className="actions">
                <Btn
                  label="검색"
                  aria-pressed={view === "검색"}
                  onClick={() => navigate("검색")}
                >
                  <Search />
                </Btn>
                <Btn
                  label={dark ? "라이트 모드" : "다크 모드"}
                  onClick={() => theme(!dark)}
                >
                  {dark ? <Sun /> : <Moon />}
                </Btn>
                {(!window.Tablet || localStorage.readbookConnection) && (
                  <button className="syncState" onClick={() => configure(true)}>
                    {cloud.status}
                  </button>
                )}
                <Btn label="설정" onClick={() => configure(true)}>
                  <Settings />
                </Btn>
              </div>
            </div>
          </div>
          {view === "나의 서재" ? (
            <Shelf
              records={(id) => navigate("독서 기록", id)}
              data={data}
              enter={enter}
              books={books}
              add={add}
              open={resume}
              edit={edit}
            />
          ) : (
            <Archive
              key={view}
              book={archiveBook}
              setBook={filterBook}
              query={archiveQuery}
              setQuery={setArchiveQuery}
              resume={resume}
              data={data}
              search={view === "검색"}
              edit={edit}
              open={enter}
            />
          )}
        </>
      )}
      {form && (
        <Modal
          title={existing ? "책 정보" : "책 등록"}
          close={() => edit(undefined)}
        >
          <BookForm
            book={form}
            save={(b, open) => {
              edit(undefined);
              if (open) start(b);
              else updateBook(b);
            }}
            remove={
              !existing
                ? undefined
                : () => {
                    if (!confirm("이 책과 모든 회차의 노트를 삭제할까요?"))
                      return;
                    change({
                      ...data,
                      books: data.books.filter((b) => b.id !== form.id),
                      pages: data.pages.filter((p) => p.book !== form.id),
                    });
                    edit(undefined);
                    if (page) history.back();
                  }
            }
          />
        </Modal>
      )}
      {settings && (
        <Modal title="서재 설정" close={() => configure(false)}>
          {(!window.Tablet || localStorage.readbookConnection) && (
            <CloudSettings cloud={cloud} />
          )}
          {!tablet && (
            <small>
              {offline
                ? "오프라인 사용 준비 완료"
                : "오프라인 설치가 확인되지 않았습니다."}
            </small>
          )}
          <h3>{tablet ? "기기에 저장된 기록" : "백업 및 복원"}</h3>
          <p>
            {tablet
              ? "앱을 삭제하기 전에 책과 노트를 파일로 백업하세요."
              : "사이트 데이터를 지우기 전에 백업하세요."}{" "}
            백업 파일은 암호화되지 않습니다.
          </p>
          <button className="primary" onClick={() => backup(data)}>
            <Download />
            전체 백업
          </button>
          {tablet && <h3 className="restoreHeading">백업 파일 가져오기</h3>}
          <div className="choices">
            {[true, false].map((mode) => (
              <button
                key={String(mode)}
                aria-label={mode ? "기기 간 병합" : "전체 복원"}
                aria-pressed={mode === sync}
                onClick={() => setSync(mode)}
              >
                {mode ? (tablet ? "기록 합치기" : "기기 간 병합") : "전체 복원"}
              </button>
            ))}
          </div>
          <p>
            {sync
              ? "같은 기록은 최근에 수정한 내용을 남깁니다. 기존 책은 삭제하지 않습니다."
              : "현재 서재의 모든 책과 노트를 파일 내용으로 교체합니다."}{" "}
            {window.Tablet
              ? "기존 기록이 있으면 먼저 백업합니다."
              : "계속하면 기존 서재 백업도 다운로드합니다."}
          </p>
          <label className={"restore" + (!sync ? " replace" : "")}>
            <Upload />
            {tablet
              ? "백업 파일 선택"
              : sync
                ? "백업 파일 병합"
                : "파일에서 복원"}
            <input
              type="file"
              accept=".readbook"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (!sync && localStorage.readbookConnection)
                  return alert(
                    "전체 복원은 연결 해제 후 가능합니다. 다시 연결하면 복원으로 사라진 기록의 삭제도 전파됩니다.",
                  );
                try {
                  const restored = schema.parse(JSON.parse(await file.text()));
                  if (
                    confirm(
                      sync
                        ? "더 최근에 수정된 기록으로 병합할까요? 같은 기록의 이전 내용은 백업에서만 볼 수 있습니다."
                        : "현재 서재 전체를 파일 속 책 " +
                            restored.books.length +
                            "권과 기록 " +
                            restored.pages.length +
                            "개로 교체합니다. 계속할까요?",
                    )
                  ) {
                    const source = latest.current;
                    if (source.books.length && !(await backup(source)))
                      return alert(
                        "백업을 저장하지 못해 가져오기를 취소했습니다. 현재 서재를 유지합니다.",
                      );
                    if (source !== latest.current)
                      return alert("서재가 바뀌었습니다. 다시 시도해 주세요.");
                    clipboard.current = undefined;
                    change(sync ? merge(latest.current, restored) : restored);
                    configure(false);
                    navigate("나의 서재");
                  }
                } catch {
                  alert("올바른 백업 파일이 아닙니다. 현재 서재를 유지합니다.");
                }
              }}
            />
          </label>
        </Modal>
      )}
    </>
  );
}
