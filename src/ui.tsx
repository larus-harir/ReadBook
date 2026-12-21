import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
} from "react";
import { Camera, Check, Ellipsis, PenLine, Plus, X } from "lucide-react";
import {
  type Book,
  type Library,
  type Page,
  statuses,
  photo,
  today,
} from "./data";

export function Btn({
  label,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" title={label} aria-label={label} {...props} />;
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <Btn label="닫기" onClick={close}>
          <X />
        </Btn>
      </header>
      {children}
    </dialog>
  );
}
export function Cover({ b }: { b: Book }) {
  const a = b.art;
  return (
    <div
      aria-hidden
      className={"cover art" + a}
      style={
        b.cover
          ? { backgroundImage: "url(" + b.cover + ")" }
          : a == null
            ? {
                backgroundColor: ["#235450", "#ae5736", "#415e77", "#705164"][
                  b.title.length % 4
                ],
              }
            : {
                backgroundImage: "url(./covers.png)",
                backgroundSize: "306% 204%",
                backgroundPosition:
                  [0.5, 50, 99.5][a % 3] + "% " + (a < 3 ? 1 : 99) + "%",
              }
      }
    >
      {!b.cover && (
        <div>
          <strong>{b.title}</strong>
          <small>{b.author}</small>
        </div>
      )}
    </div>
  );
}
export function BookForm({
  book,
  save,
  remove,
}: {
  book: Book;
  save: (b: Book, open: boolean) => void;
  remove?: () => void;
}) {
  const [b, set] = useState(book);
  const [busy, setBusy] = useState(false);
  function field(key: keyof Book, label: string, type = "text") {
    return (
      <label key={key}>
        {label}
        <input
          type={type}
          min={type === "number" ? 0 : undefined}
          value={String(b[key] || "")}
          required={key === "title"}
          onChange={(e) =>
            set({
              ...b,
              [key]:
                type === "number" ? Number(e.target.value) : e.target.value,
            })
          }
        />
      </label>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!b.title.trim()) return alert("책 제목을 입력해 주세요.");
        if (b.total && b.position > b.total)
          return alert("현재 쪽수가 전체 쪽수보다 큽니다.");
        save(
          {
            ...b,
            title: b.title.trim(),
            sample: false,
            started: b.started || (b.status === "읽는 중" ? today() : ""),
            finished: b.finished || (b.status === "완독" ? today() : ""),
            updated: Date.now(),
          },
          !remove && b.status === "읽는 중",
        );
      }}
    >
      <div className="row formTop">
        <label className="upload">
          {b.cover || b.art != null ? (
            <Cover b={b} />
          ) : (
            <>
              <Camera />
              표지 추가
            </>
          )}
          <input
            hidden
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setBusy(true);
              try {
                const { src } = await photo(file, 900);
                set((v) => ({ ...v, cover: src }));
              } catch {
                alert("사진을 읽지 못했습니다.");
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        <div className="grow">
          {field("title", "책 제목")}
          {field("author", "저자")}
        </div>
      </div>
      <div className="choices">
        {statuses.map((s) => (
          <Btn
            key={s}
            label={s}
            aria-pressed={s === b.status}
            onClick={() =>
              set({
                ...b,
                status: s,
                finished: s === "완독" ? b.finished || today() : "",
              })
            }
          >
            {s === b.status && <Check />}
            {s}
          </Btn>
        ))}
      </div>
      <div className="fields">
        {field("position", "현재 쪽", "number")}
        {field("total", "전체 쪽", "number")}
      </div>
      <details>
        <summary>상세 정보</summary>
        <div className="fields">
          {field("publisher", "출판사")}
          {field("translator", "번역자")}
          {field("genre", "장르")}
          {field("tags", "태그")}
          {field("started", "시작일", "date")}
          {field("finished", "완료일", "date")}
        </div>
      </details>
      <footer>
        {remove && (
          <Btn label="책 삭제" className="danger" onClick={remove}>
            책 삭제
          </Btn>
        )}
        <button className="primary" disabled={busy}>
          {remove
            ? "변경 저장"
            : b.status === "읽는 중"
              ? "등록하고 필기 시작"
              : "등록하기"}
        </button>
      </footer>
    </form>
  );
}
export function progress(b: Book) {
  return b.status === "완독"
    ? 100
    : b.total
      ? Math.min(100, Math.round((100 * b.position) / b.total))
      : 0;
}
export function Shelf({
  data,
  enter,
  books,
  open,
  edit,
  add,
}: {
  data: Library;
  enter: (p: Page) => void;
  books: Book[];
  open: (b: Book) => void;
  edit: (b: Book) => void;
  add: () => void;
}) {
  const [filter, setFilter] = useState("전체");
  const [sort, setSort] = useState("최근순");
  const recent = data.pages
    .filter((p) => !p.organized)
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 3);
  if (!books.length)
    return (
      <main className="firstBook">
        <h1>나의 서재</h1>
        <p>읽고 있는 책을 등록해 보세요.</p>
        <button className="primary" onClick={add}>
          <Plus />책 등록
        </button>
      </main>
    );
  const current = books.find((b) => b.status === "읽는 중");
  const visible = books.filter((b) => filter === "전체" || b.status === filter);
  if (sort === "제목순")
    visible.sort((a, b) => a.title.localeCompare(b.title, "ko"));
  if (sort === "저자순")
    visible.sort((a, b) => a.author.localeCompare(b.author, "ko"));
  return (
    <main>
      <header>
        <h1>나의 서재</h1>
        <button className="primary" onClick={add}>
          <Plus />책 등록
        </button>
      </header>
      {current && (
        <section className="resume">
          <button
            className="featured"
            aria-label="최근 책 열기"
            onClick={() => open(current)}
          >
            <Cover b={current} />
          </button>
          <div className="grow">
            <small>이어서 읽기 · {current.round}회차</small>
            <h2>{current.title}</h2>
            <div className="by">{current.author}</div>
            <div className="row meter">
              {current.total > 0 && (
                <progress max="100" value={progress(current)} />
              )}
              {current.position || 1}
              {current.total ? " / " + current.total : ""}쪽
            </div>
          </div>
          <button className="primary" onClick={() => open(current)}>
            <PenLine />
            이어서 기록하기
          </button>
        </section>
      )}
      {!window.Tablet && recent.length > 0 && (
        <section className="inbox">
          <h2>정리를 기다리는 기록</h2>
          {recent.map((p) => (
            <button key={p.id} onClick={() => enter(p)}>
              <span>{data.books.find((b) => b.id === p.book)?.title}</span>
              <strong>{p.title || p.transcript || p.memo || p.kind}</strong>
              <small>
                {p.readDate || new Date(p.created).toLocaleDateString("sv-SE")}
              </small>
            </button>
          ))}
        </section>
      )}
      <header className="filters">
        <div className="row">
          {["전체", ...statuses].map((s) => (
            <button
              key={s}
              aria-pressed={s === filter}
              onClick={() => setFilter(s)}
            >
              {s}
              {s === "전체" && <small>{books.length}</small>}
            </button>
          ))}
        </div>
        <select
          aria-label="정렬"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          {["최근순", "제목순", "저자순"].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </header>
      <section className="grid">
        {visible.map((b) => (
          <article key={b.id}>
            <button className="book" onClick={() => open(b)}>
              <Cover b={b} />
              <strong>{b.title}</strong>
              <span>{b.author}</span>
            </button>
            <Btn
              className="more"
              label={b.title + " 정보 수정"}
              onClick={() => edit(b)}
            >
              <Ellipsis />
            </Btn>
          </article>
        ))}
      </section>
      {!visible.length && (
        <p className="empty">
          {books.length
            ? "이 상태의 책이 없습니다."
            : "책을 등록해 첫 기록을 시작하세요."}
        </p>
      )}
    </main>
  );
}

export function PageList({
  data,
  pages,
  open,
}: {
  data: Library;
  pages: Page[];
  open: (p: Page) => void;
}) {
  return (
    <div className="records">
      {pages.map((p) => {
        const b = data.books.find((b) => b.id === p.book)!;
        return (
          <button key={p.id} onClick={() => open(p)}>
            <Cover b={b} />
            <div className="grow">
              <small>
                {b.title} · {p.round}회차{" "}
                {p.position ? " · " + p.position + "쪽" : ""} {p.chapter}
              </small>
              <strong>{p.title || p.memo || p.transcript || p.kind}</strong>
              <small>
                {p.organized ? "정리 완료" : "미정리"} · 독서{" "}
                {p.readDate || new Date(p.created).toLocaleDateString("sv-SE")}{" "}
                · 수정 {new Date(p.updated).toLocaleDateString("sv-SE")} ·{" "}
                {p.kind} {p.tags}
              </small>
            </div>
          </button>
        );
      })}
      {!pages.length && <p className="empty">표시할 기록이 없습니다.</p>}
    </div>
  );
}
function sessions(pages: Page[]) {
  const periods = pages
    .flatMap((page) =>
      (page.activity ?? [{ start: page.created, end: page.updated }]).map(
        (span) => ({ ...span, page }),
      ),
    )
    .sort((a, b) => a.start - b.start);
  const groups: { start: number; end: number; pages: Page[] }[] = [];
  for (const { start, end, page } of periods) {
    const last = groups.at(-1);
    if (!last || start - last.end >= 30 * 60 * 1000)
      groups.push({ start, end, pages: [page] });
    else {
      last.end = Math.max(last.end, end);
      if (!last.pages.includes(page)) last.pages.push(page);
    }
  }
  return groups.reverse();
}
export function Archive({
  data,
  open,
  edit,
  search,
}: {
  data: Library;
  open: (p: Page) => void;
  edit: (b: Book) => void;
  search: boolean;
}) {
  const [query, setQuery] = useState("");
  const [book, setBook] = useState("");
  const [sort, setSort] = useState("독서일순");
  const [inbox, setInbox] = useState(false);
  const keys = query.toLowerCase().trim().split(/\s+/);
  const match = (...parts: string[]) =>
    keys.every((k) => parts.join(" ").toLowerCase().includes(k));
  const fields = (b: Book) => [
    b.title,
    b.author,
    b.tags,
    b.genre,
    b.translator,
    b.publisher,
  ];
  const pages = data.pages
    .filter((p) => {
      const b = data.books.find((b) => b.id === p.book)!;
      return (
        (!inbox || !p.organized) &&
        (!book || p.book === book) &&
        match(
          ...fields(b),
          p.title,
          p.memo,
          p.transcript,
          p.tags,
          p.kind,
          p.chapter,
        )
      );
    })
    .sort((a, b) =>
      sort === "독서일순"
        ? (
            b.readDate || new Date(b.created).toLocaleDateString("sv-SE")
          ).localeCompare(
            a.readDate || new Date(a.created).toLocaleDateString("sv-SE"),
          ) || b.created - a.created
        : sort === "수정일순"
          ? b.updated - a.updated
          : a.position - b.position,
    );
  return (
    <main>
      <h1>{search ? "통합 검색" : "독서 기록"}</h1>
      <div className="row find">
        <button aria-pressed={inbox} onClick={() => setInbox(!inbox)}>
          미정리만
        </button>
        <input
          type="search"
          autoFocus={search}
          placeholder="책, 메모, 옮긴 글, 태그 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="책 선택"
          value={book}
          onChange={(e) => setBook(e.target.value)}
        >
          <option value="">모든 책</option>
          {data.books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>
        <select
          aria-label="기록 정렬"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option>독서일순</option>
          <option>수정일순</option>
          <option>페이지순</option>
          <option>세션별</option>
        </select>
      </div>
      {search &&
        data.books
          .filter((b) => match(...fields(b)) && (!book || b.id === book))
          .map((b) => (
            <button className="result" key={b.id} onClick={() => edit(b)}>
              {b.title} · {b.author}
            </button>
          ))}
      {sort === "세션별" && pages.length ? (
        sessions(pages).map((s) => (
          <section className="session" key={s.start}>
            <h3>
              {new Date(s.start).toLocaleString("ko-KR", {
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              –{" "}
              {new Date(s.end).toLocaleTimeString("ko-KR", {
                timeStyle: "short",
              })}
            </h3>
            <PageList pages={s.pages} data={data} open={open} />
          </section>
        ))
      ) : (
        <PageList pages={pages} data={data} open={open} />
      )}
    </main>
  );
}
