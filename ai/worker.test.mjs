import worker from "./worker.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";

const png =
  "data:image/png;base64," +
  readFileSync(new URL("../public/192.png", import.meta.url)).toString(
    "base64",
  );
const token = () => randomBytes(32).toString("hex");

for (const status of ["completed", "incomplete"]) {
  test(
    "인증, 크기 제한, 동시 요청과 일일 한도, 응답 검증 " + status,
    async (t) => {
      const access = token(),
        key = token();
      const calls = [];
      const mf = new Miniflare(
        convertV4MiniflareOptions({
          modules: true,
          scriptPath: "ai/worker.mjs",
          compatibilityDate: "2026-01-01",
          compatibilityFlags: ["nodejs_compat"],
          durableObjects: { QUOTA: { className: "InkQuota", useSQLite: true } },
          bindings: {
            ACCESS_TOKEN: access,
            OPENAI_API_KEY: key,
            DAILY_LIMIT: "1",
            MODEL: "gpt-5.4-mini",
          },
          outboundService: async (request) => {
            calls.push([
              request.url,
              request.headers.get("authorization"),
              await request.json(),
            ]);
            return Response.json({
              status,
              usage: { input_tokens: 333, output_tokens: 20 },
              output: [
                {
                  type: "message",
                  content: [{ type: "output_text", text: "니체 [판독 불가]" }],
                },
              ],
            });
          },
        }),
      );
      t.after(() => mf.dispose());
      const send = (auth = access, image = png, hint = "참고문") =>
        mf.dispatchFetch("https://test.invalid/transcribe", {
          method: "POST",
          headers: {
            authorization: "Bearer " + auth,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            image,
            hint,
            title: "excluded",
            model: "ignored",
            instructions: "ignored",
          }),
        });
      assert.equal((await send(token())).status, 401);
      assert.equal((await send(access, "https://invalid.example")).status, 400);
      assert.equal((await send(access, png, "x".repeat(3001))).status, 400);
      const oversized = new Request("https://test.invalid/transcribe", {
        method: "POST",
        headers: {
          authorization: "Bearer " + access,
          "Content-Type": "application/json",
        },
        body: "x".repeat(1900000),
      });
      assert.equal(
        (
          await worker.fetch(oversized, {
            ACCESS_TOKEN: access,
            OPENAI_API_KEY: key,
          })
        ).status,
        413,
      );
      assert.equal(calls.length, 0);
      const responses = await Promise.all([send(), send()]);
      assert.equal(calls.length, 1);
      const [url, auth, body] = calls[0];
      assert.equal(url, "https://api.openai.com/v1/responses");
      assert.equal(auth, "Bearer " + key);
      assert.equal(body.model, "gpt-5.4-mini");
      assert.equal(body.store, false);
      assert.equal(body.input[0].content[0].image_url, png);
      assert.ok(body.input[0].content[1].text.includes("참고문"));
      assert.ok(!JSON.stringify(body).includes("excluded"));
      const reply = responses.find((r) => r.status !== 429);
      assert.ok(responses.some((r) => r.status === 429));
      assert.equal(reply.status, status === "completed" ? 200 : 502);
      assert.equal(reply.headers.get("Cache-Control"), "no-store");
      if (reply.ok)
        assert.deepEqual(await reply.json(), {
          text: "니체 [판독 불가]",
          input: 333,
          output: 20,
          remaining: 0,
        });
    },
  );
}

import { distance, evaluate } from "./cer.mjs";
test("CER에 한글 정규화, 빠진 줄바꿈, 추가·삭제·치환 반영", () => {
  assert.deepEqual(distance("니체", "니체".normalize("NFD")), {
    edits: 0,
    ins: 0,
    sub: 0,
    del: 0,
    length: 2,
  });
  assert.equal(distance("가\n나", "가나").del, 1);
  assert.equal(distance("니체", "니채").sub, 1);
  assert.equal(distance("가", "가나").ins, 1);
  assert.equal(
    evaluate([
      { reference: "니체", basic: "니채" },
      { reference: "하나", basic: "하나" },
    ])[1].cer,
    0.25,
  );
  assert.equal(evaluate([{ reference: "니체", basic: "니채" }])[2].cer, null);
});
