// One random bearer key per private library. No client-provided owner ID.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "Authorization, If-Match, If-None-Match, Content-Type",
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Expose-Headers": "ETag",
  "Cache-Control": "private, no-store",
  "Content-Type": "text/plain",
};
function reply(status, body = null, version) {
  return new Response(body, {
    status,
    headers:
      version === undefined
        ? headers
        : { ...headers, ETag: '"' + version + '"' },
  });
}
async function identify(request, env) {
  const auth = request.headers.get("Authorization");
  if (!auth || !env.READBOOK_KEYS) return;
  const digest = (value) =>
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const supplied = await digest(auth);
  for (const [owner, key] of Object.entries(JSON.parse(env.READBOOK_KEYS))) {
    if (
      typeof key === "string" &&
      key.length >= 32 &&
      crypto.subtle.timingSafeEqual(await digest("Bearer " + key), supplied)
    )
      return owner;
  }
}
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/library")
      return env.ASSETS.fetch(request);
    if (request.method === "OPTIONS") return reply(204);
    try {
      const owner = await identify(request, env);
      if (!owner) return reply(401);
      const sql = (query, ...args) =>
        env.DB.prepare(query).bind(owner, ...args);
      const current = async () =>
        Number(
          (await sql(
            "SELECT max(version) AS v FROM revisions WHERE owner=?",
          ).first("v")) ?? 0,
        );
      const version = await current();
      if (request.method === "GET") {
        if (request.headers.get("If-None-Match") === '"' + version + '"')
          return reply(304);
        if (version === 0) return reply(204, null, 0);
        const rows = await sql(
          "SELECT payload FROM chunks WHERE owner=? AND version=? ORDER BY part",
          version,
        ).raw();
        if (!rows.length) return reply(409);
        return reply(200, rows.map((row) => row[0]).join(""), version);
      }
      if (request.method !== "PUT") return reply(405);
      if (request.headers.get("If-Match") !== '"' + version + '"')
        return reply(409);
      const limit = 16 * 1024 * 1024;
      if (Number(request.headers.get("Content-Length")) > limit)
        return reply(413);
      const text = await request.text();
      if (text.length > limit) return reply(413);
      if (!text.startsWith("H4sI")) return reply(400);
      // A racing writer hits the primary key. D1 rolls back the entire batch.
      const next = version + 1;
      const writes = [
        sql(
          "INSERT INTO revisions(owner,version,saved) VALUES(?,?,unixepoch())",
          next,
        ),
      ];
      for (let i = 0; i < text.length; i += 700000)
        writes.push(
          sql(
            "INSERT INTO chunks VALUES(?,?,?,?)",
            next,
            i,
            text.slice(i, i + 700000),
          ),
        );
      writes.push(
        sql("DELETE FROM revisions WHERE owner=? AND version<=?", next - 3),
      );
      try {
        await env.DB.batch(writes);
      } catch (error) {
        if ((await current()) !== version) return reply(409);
        throw error;
      }
      return reply(204, null, next);
    } catch {
      return reply(503);
    }
  },
};
