import type { Snapshot } from "./sync";
import { openDB } from "idb";
import { z } from "zod";

const str = z.string(),
  num = z.number(),
  id = str.min(1),
  img = str.regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
export const statuses = ["읽을 예정", "읽는 중", "완독"] as const;
const bookSchema = z.object({
  id,
  title: str.trim().min(1),
  author: str,
  publisher: str,
  translator: str,
  genre: str,
  tags: str,
  total: num.nonnegative(),
  position: num.nonnegative(),
  started: str,
  finished: str,
  status: z.enum(statuses),
  round: num.int().positive(),
  updated: num,
  cover: img.optional(),
  art: num.int().min(0).max(5).optional(),
  sample: z.boolean().optional(),
  last: str.optional(),
});
export type Book = z.infer<typeof bookSchema>;
const point = z.object({ x: num, y: num, p: num, time: num.optional() });
export type Point = z.infer<typeof point>;
const stroke = z.object({
  points: z.array(point).min(1),
  color: str.regex(/^#[a-f\d]{6}$/i),
  width: num.positive(),
  marker: z.boolean(),
});
export type Stroke = z.infer<typeof stroke>;
const pageSchema = z.object({
  id,
  book: id,
  round: num.int().positive(),
  created: num,
  readDate: str.optional(),
  organized: z.boolean().optional(),
  activity: z.array(z.object({ start: num, end: num })).optional(),
  updated: num,
  position: num.nonnegative(),
  chapter: str,
  title: str,
  tags: str,
  kind: str,
  paper: z.enum(["줄", "모눈", "무지"]),
  ink: z.array(stroke),
  photos: z.array(
    z.object({
      src: img,
      x: num,
      y: num,
      w: num.positive(),
      h: num.positive(),
      turn: num.int().min(0).max(3).optional(),
    }),
  ),
  memo: str,
  transcript: str,
});
export type Page = z.infer<typeof pageSchema>;
export const schema = z
  .object({
    version: z.literal(1),
    books: z.array(bookSchema),
    pages: z.array(pageSchema),
  })
  .refine((d) => {
    const ids = new Set(d.books.map((b) => b.id));
    return (
      ids.size === d.books.length &&
      new Set(d.pages.map((p) => p.id)).size === d.pages.length &&
      d.pages.every(
        (p) => ids.has(p.book) && !d.books.find((b) => b.id === p.book)?.sample,
      )
    );
  })
  .transform((d) => ({ ...d, books: d.books.filter((b) => !b.sample) }));
export type Library = z.infer<typeof schema>;
export const today = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
export function blankBook(): Book {
  return {
    id: crypto.randomUUID(),
    title: "",
    author: "",
    publisher: "",
    translator: "",
    genre: "",
    tags: "",
    total: 0,
    position: 0,
    started: "",
    finished: "",
    status: "읽는 중",
    round: 1,
    updated: Date.now(),
  };
}
export function blankPage(b: Book): Page {
  return {
    id: crypto.randomUUID(),
    book: b.id,
    round: b.round,
    created: Date.now(),
    updated: Date.now(),
    position: b.position,
    chapter: "",
    title: "",
    tags: "",
    kind: "자유 메모",
    paper: "줄",
    ink: [],
    photos: [],
    memo: "",
    transcript: "",
  };
}
const db = openDB("reader-library", 1, {
  upgrade(d) {
    for (const s of ["books", "pages", "meta"]) d.createObjectStore(s);
  },
});
let revision = 0;
export async function load(): Promise<Library> {
  const tx = (await db).transaction(["books", "pages", "meta"]);
  const [books, pages, rev] = await Promise.all([
    tx.objectStore("books").getAll(),
    tx.objectStore("pages").getAll(),
    tx.objectStore("meta").get("revision"),
  ]);
  revision = rev ?? 0;

  return schema.parse({ version: 1, books, pages });
}
// Compare revisions within the write transaction so stale tabs cannot overwrite new notes.
export async function isCurrent() {
  return ((await (await db).get("meta", "revision")) ?? 0) === revision;
}
export async function checkpoint(): Promise<Snapshot | undefined> {
  return (await db).get("meta", "checkpoint");
}
export async function persist(
  prev: Library | null,
  next: Library,
  checkpoint?: Snapshot,
) {
  const tx = (await db).transaction(["books", "pages", "meta"], "readwrite");
  const meta = tx.objectStore("meta");
  const done = tx.done;
  if (((await meta.get("revision")) ?? 0) !== revision)
    throw Error(
      "다른 창에서 변경되었습니다. 현재 내용을 백업한 뒤 다시 열어 주세요.",
    );
  for (const key of ["books", "pages"] as const) {
    const store = tx.objectStore(key);
    if (!prev) store.clear();
    const old = new Map<string, Book | Page>();
    prev?.[key].forEach((item) => old.set(item.id, item));
    for (const item of next[key]) {
      if (old.get(item.id) !== item) store.put(item, item.id);
      old.delete(item.id);
    }
    for (const id of old.keys()) store.delete(id);
  }
  if (checkpoint) meta.put(checkpoint, "checkpoint");
  meta.put(revision + 1, "revision");
  await done;
  revision++;
}
declare global {
  interface Window {
    savedFile?: (id: number, ok: boolean) => void;
  }
}
let fileSequence = 0;
const fileResults = new Map<number, (ok: boolean) => void>();
window.savedFile = (id, ok) => fileResults.get(id)?.(ok);
export function download(name: string, text: string): Promise<boolean> {
  if (window.Tablet) {
    const id = ++fileSequence;
    return new Promise((resolve) => {
      const finish = (ok: boolean) => {
        fileResults.delete(id);
        resolve(ok);
      };
      fileResults.set(id, finish);
      try {
        window.Tablet!.postMessage(
          JSON.stringify({ type: "save", id, name, text }),
        );
      } catch {
        finish(false);
      }
    });
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  return Promise.resolve(true);
}
export function backup(data: Library) {
  return download("library-" + today() + ".readbook", JSON.stringify(data));
}
export function exportPage(b: Book, p: Page, md: boolean) {
  const body = [
    (md ? "# " : "") + (p.title || b.title),
    [
      b.title,
      b.author,
      p.round + "회차",
      p.position ? "p. " + p.position : "",
      p.chapter,
      p.kind,
      p.tags,
      new Date(p.created).toLocaleString("ko-KR"),
    ]
      .filter(Boolean)
      .join(" · "),
    p.transcript && (md ? "## " : "") + "옮긴 글\n\n" + p.transcript,
    p.memo && (md ? "## " : "") + "메모\n\n" + p.memo,
  ]
    .filter(Boolean)
    .join("\n\n");
  download(
    "readbook-export-" + (p.title || b.title) + (md ? ".md" : ".txt"),
    body,
  );
}
export async function photo(file: File, limit = 1800) {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, limit / Math.max(image.width, image.height));
  const c = document.createElement("canvas");
  c.width = image.width * scale;
  c.height = image.height * scale;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(image, 0, 0, c.width, c.height);
  image.close();
  return { src: c.toDataURL("image/jpeg", 0.9), ratio: c.height / c.width };
}

// Manual sync keeps deletions local. Prefer the newest complete version of each record.
export function merge(local: Library, incoming: Library): Library {
  function newest<T extends { id: string; updated: number }>(
    left: T[],
    right: T[],
  ) {
    const values = new Map(left.map((v) => [v.id, v]));
    for (const item of right) {
      const current = values.get(item.id);
      if (!current || item.updated > current.updated) values.set(item.id, item);
    }
    return Array.from(values.values());
  }
  return {
    version: 1,
    books: newest(local.books, incoming.books).filter((b) => !b.sample),
    pages: newest(local.pages, incoming.pages),
  };
}
