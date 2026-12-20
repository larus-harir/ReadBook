import type { Book, Library, Page } from "./data";
export const empty: Library = { version: 1, books: [], pages: [] };
export function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
// Compare to the last acknowledged snapshot, never to the other device's clock.
function index<T extends { id: string }>(items: T[]) {
  return new Map(items.map((item) => [item.id, item]));
}
function combine<T extends Book | Page>(
  base: T | undefined,
  local: T,
  remote: T,
) {
  const next = { ...remote };
  let conflict = false;
  for (const field of new Set([
    ...Object.keys(local),
    ...Object.keys(remote),
  ]) as Set<keyof T>) {
    if (field === "updated" || field === "activity") continue;
    if (same(local[field], base?.[field])) continue;
    if (
      !same(remote[field], base?.[field]) &&
      !same(local[field], remote[field])
    )
      conflict = true;
    else next[field] = local[field];
  }
  next.updated = Math.max(local.updated, remote.updated);
  return { next, conflict };
}
export function reconcile(
  base: Library,
  local: Library,
  remote: Library,
): Library {
  const books = index(remote.books),
    pages = index(remote.pages);
  const previousBooks = index(base.books),
    previousPages = index(base.pages);
  const localPages = index(local.pages),
    localBooks = index(local.books);
  for (const id of new Set([...previousPages.keys(), ...localPages.keys()])) {
    const before = previousPages.get(id),
      left = localPages.get(id),
      right = pages.get(id);
    if (same(left, before) || same(left, right)) continue;
    if (same(right, before)) {
      if (left) pages.set(id, left);
      else pages.delete(id);
    } else if (left && right) {
      const { next, conflict } = combine(before, left, right);
      pages.set(id, next);
      if (conflict) {
        const copy = {
          ...left,
          id: crypto.randomUUID(),
          organized: false,
          title: "[충돌 사본] " + (left.title || left.kind),
        };
        pages.set(copy.id, copy);
      }
    } else {
      const survivor = (left || right)!;
      pages.set(id, {
        ...survivor,
        organized: false,
        title: "[삭제 충돌] " + survivor.title,
      });
    }
  }
  for (const id of new Set([...previousBooks.keys(), ...localBooks.keys()])) {
    const before = previousBooks.get(id),
      left = localBooks.get(id),
      right = books.get(id);
    if (same(left, before) || same(left, right)) continue;
    if (same(right, before)) {
      if (left) books.set(id, left);
      else books.delete(id);
    } else if (left && right) {
      const { next } = combine(before, left, right);
      books.set(id, next);
    } else if (left) books.set(id, left);
  }
  for (const page of pages.values()) {
    if (!books.has(page.book))
      books.set(
        page.book,
        (localBooks.get(page.book) ||
          remote.books.find((b) => b.id === page.book))!,
      );
  }
  return { version: 1, books: [...books.values()], pages: [...pages.values()] };
}
