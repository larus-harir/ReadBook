import { useRef, useState, useEffect } from "react";
import { schema, type Library, checkpoint, isCurrent } from "./data";
import { empty, reconcile, same } from "./reconcile";

type Access = { url: string; key: string };
export type Snapshot = {
  version: string;
  library: Library;
  theme: string;
  scope: string;
};
const shared = location.hostname.endsWith(".github.io");
function access(): Access | null {
  if (shared) return null;
  try {
    const value = JSON.parse(
      localStorage.getItem("readbookConnection") || "null",
    );
    return typeof value?.url === "string" && typeof value?.key === "string"
      ? value
      : null;
  } catch {
    return null;
  }
}
const encode = async (value: object) => {
  const reader = new FileReader();
  const output = new Response(
    new Blob([JSON.stringify(value)])
      .stream()
      .pipeThrough(new CompressionStream("gzip")),
  );
  const blob = await output.blob();
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("압축 실패"));
    reader.readAsDataURL(blob);
  });
};
async function decode(payload: string) {
  const compressed = Uint8Array.from(atob(payload), (c) => c.charCodeAt(0));
  const raw = await new Response(
    new Blob([compressed])
      .stream()
      .pipeThrough(new DecompressionStream("gzip")),
  ).json();
  return {
    library: schema.parse(raw.library),
    theme: raw.theme === "dark" ? "dark" : "light",
  };
}
async function request(auth: Access, version?: string, text?: string) {
  const headers: Record<string, string> = {
    Authorization: "Bearer " + auth.key,
  };
  if (version) headers[text ? "If-Match" : "If-None-Match"] = version;
  const result = await fetch(auth.url + "/api/library", {
    method: text ? "PUT" : "GET",
    body: text,
    headers,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (result.status === 304) return null;
  if (!result.ok)
    throw Error(
      (
        {
          401: "연결 키 확인 필요",
          409: "다른 기기 변경 감지 · 재시도 예정",
          413: "서재 용량 초과 · 백업 필요",
        } as Record<number, string>
      )[result.status] || "서버 연결 실패",
    );
  const tag = result.headers.get("ETag");
  if (!tag) throw Error("동기화 서버 주소 확인 필요");
  return { tag, result };
}

export function useCloud(
  data: Library,
  ready: () => boolean,
  apply: (snapshot: Snapshot) => void,
  dark: boolean,
) {
  const [status, setStatus] = useState(
    access() ? "연결 대기" : "기기에만 저장",
  );
  const busy = useRef(false);
  const acknowledged = useRef<Library | null>(null);
  const current = useRef(data);
  current.current = data;
  const run = useRef(async () => {});
  run.current = async () => {
    const auth = access();
    if (!auth || busy.current || !ready()) return;
    busy.current = true;
    const source = current.current;
    const theme = dark ? "dark" : "light";
    const unchanged = () =>
      source === current.current &&
      ready() &&
      same(auth, access()) &&
      localStorage.theme === theme;
    try {
      if (!navigator.onLine) throw Error("오프라인 · 연결 시 재시도");
      if (!(await isCurrent())) throw Error("다른 창에서 변경됨 · 다시 열기");
      const base = await checkpoint();
      const scope =
        auth.url +
        "#" +
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(auth.key),
            ),
          ),
        ).join(".");
      if (base && base.scope !== scope)
        throw Error("기존 서재와 다른 연결 키입니다");
      const local = schema.parse({
        ...source,
        books: source.books.filter((b) => !b.sample),
      });
      if (
        base &&
        same(base.library, local) &&
        base.theme === theme &&
        status === "동기화 완료" &&
        document.hidden
      )
        return;
      const fetched = await request(auth, base?.version);
      const remote = fetched
        ? fetched.result.status === 204
          ? { library: empty, theme }
          : await decode(await fetched.result.text())
        : base!;
      const library = schema.parse(
        reconcile(base?.library || empty, local, remote.library),
      );
      const nextTheme = !base || base.theme === theme ? remote.theme : theme;
      let version = fetched?.tag || base!.version;
      if (!same(library, remote.library) || nextTheme !== remote.theme) {
        const payload = await encode({ library, theme: nextTheme });
        if (!unchanged() || !(await isCurrent())) return;
        version = (await request(auth, version, payload))!.tag;
      }
      if (!unchanged()) return;
      if (
        base?.version !== version ||
        !same(local, library) ||
        theme !== nextTheme
      ) {
        if (document.querySelector(".draw:active")) return;
        acknowledged.current = library;
        apply({ library, version, theme: nextTheme, scope });
      }
      if (!fetched && base && same(local, library))
        acknowledged.current = source;
      setStatus("동기화 완료");
    } catch (e) {
      if (same(auth, access()))
        setStatus(
          e instanceof Error && /[가-힣]/.test(e.message)
            ? e.message
            : "동기화 실패 · 로컬 유지",
        );
    } finally {
      busy.current = false;
    }
  };
  useEffect(() => {
    const trigger = () => void run.current();
    const timer = setInterval(trigger, 30000);
    window.addEventListener("online", trigger);
    window.addEventListener("focus", trigger);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", trigger);
      window.removeEventListener("focus", trigger);
    };
  }, []);
  useEffect(() => {
    if (!access()) return;
    if (acknowledged.current !== data)
      setStatus(navigator.onLine ? "동기화 대기" : "오프라인 · 연결 시 재시도");
    const timer = setTimeout(() => void run.current(), 1800);
    return () => clearTimeout(timer);
  }, [data, dark]);
  function disconnect() {
    localStorage.removeItem("readbookConnection");
    setStatus("연결 해제 · 로컬 유지");
  }
  function connect(url: string, key: string) {
    try {
      const endpoint = new URL(url);
      if (
        (endpoint.protocol !== "https:" &&
          !(
            endpoint.hostname === "localhost" &&
            location.hostname === "localhost"
          )) ||
        endpoint.username ||
        endpoint.password ||
        endpoint.pathname !== "/"
      )
        throw Error();
      if (key.trim().length < 32) return setStatus("32자 이상의 연결 키 필요");
      localStorage.readbookConnection = JSON.stringify({
        url: endpoint.origin,
        key: key.trim(),
      });
      setStatus("연결 중");
      void run.current();
    } catch {
      setStatus("HTTPS 서버 주소를 확인하세요");
    }
  }
  return { status, connect, disconnect, run: () => void run.current() };
}

export function CloudSettings({
  cloud,
}: {
  cloud: ReturnType<typeof useCloud>;
}) {
  const [url, setUrl] = useState(
    access()?.url || (!window.Tablet ? location.origin : ""),
  );
  const [key, setKey] = useState("");
  if (shared)
    return (
      <p>
        공개 미리보기는 기기에만 저장합니다. 동기화는 전용 Workers 주소에서
        연결하세요.
      </p>
    );
  return (
    <section className="cloud">
      <h3>기기 동기화</h3>
      <p role="status">{cloud.status}</p>
      {access() ? (
        <>
          <button type="button" onClick={cloud.run}>
            지금 동기화
          </button>
          <button type="button" onClick={cloud.disconnect}>
            연결 해제
          </button>
        </>
      ) : (
        <>
          <label>
            내 서버 주소
            <input
              type="url"
              placeholder="https://…workers.dev"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <label>
            개인 연결 키
            <input
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
          </label>
          <p>
            신뢰하는 개인 기기에서만 연결하세요. 키는 이 기기에 저장되며 기록과
            사진은 지정한 서버로 전송됩니다. 삭제도 동기화됩니다.
          </p>
          <button
            type="button"
            className="primary"
            onClick={() => {
              cloud.connect(url, key);
              setKey("");
            }}
          >
            서재 연결
          </button>
        </>
      )}
    </section>
  );
}
