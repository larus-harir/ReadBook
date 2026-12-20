// Run in the project root. Secrets never enter dist, wrangler.jsonc or the APK.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
const config = JSON.parse(fs.readFileSync("wrangler.jsonc", "utf8"));
const path = "wrangler.remote.json";
const provision = process.argv.includes("--setup");
const dry = process.argv.includes("--dry-run");
function run(args, options = {}) {
  return execFileSync(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", ...args],
    { stdio: "inherit", ...options },
  );
}
const name = config.d1_databases[0].database_name;
let id = process.env.READBOOK_DB_ID;
if (provision) {
  if (process.env.CI)
    throw Error("Run initial setup on your personal computer.");
  const list = () =>
    JSON.parse(
      run(["d1", "list", "--json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
  if (list().some((d) => d.name === name))
    throw Error("Database already exists. Use READBOOK_DB_ID for updates.");
  run(["d1", "create", name, "--location", "apac", "--no-update-config"]);
  id = list().find((d) => d.name === name)?.uuid;
}
if (!id && !dry) throw Error("Set READBOOK_DB_ID before deploying");
if (id) config.d1_databases[0].database_id = id;
fs.writeFileSync(path, JSON.stringify(config));
const flags = ["--config", path];
if (dry) run(["deploy", "--dry-run", ...flags]);
else {
  run([
    "d1",
    "execute",
    name,
    "--remote",
    "--yes",
    "--file",
    "cloud/schema.sql",
    ...flags,
  ]);
  run(["deploy", ...flags]);
  if (provision) {
    fs.mkdirSync("private", { recursive: true, mode: 0o700 });
    const key = randomBytes(32).toString("hex");
    fs.writeFileSync("private/connection.txt", key, {
      mode: 0o600,
      flag: "wx",
    });
    run(["secret", "put", "READBOOK_KEYS", ...flags], {
      input: JSON.stringify({ owner: key }),
      stdio: ["pipe", "inherit", "inherit"],
    });
    console.log(
      "연결 키는 private/connection.txt에 보관했습니다. READBOOK_DB_ID =",
      id,
    );
  }
}
