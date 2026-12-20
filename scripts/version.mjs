// Single source of truth for the desktop version: package.json.
// Tauri reads it directly (tauri.conf.json "version": "../package.json"); this script mirrors it
// into Cargo (workspace), package-lock.json, Cargo.lock and the sync relay.
//
//   node scripts/version.mjs patch|minor|major|X.Y.Z   bump + sync everything
//   node scripts/version.mjs --check                    fail if anything drifted (run by app:build)
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const read = (f) => readFileSync(f, "utf8");
const readJson = (f) => JSON.parse(read(f));
const writeJson = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
const SEMVER = /^\d+\.\d+\.\d+$/;

const cargoVersion = () => read("Cargo.toml").match(/\[workspace\.package\][^[]*?\nversion = "([^"]+)"/)?.[1];
const lockVersion = () => readJson("package-lock.json").version;
const tauriVersion = () => readJson("src-tauri/tauri.conf.json").version;
const relayVersion = () => readJson("sync-relay/package.json").version;

function check() {
  const v = readJson("package.json").version;
  const found = { "Cargo.toml": cargoVersion(), "package-lock.json": lockVersion(), "sync-relay/package.json": relayVersion() };
  const bad = Object.entries(found).filter(([, x]) => x !== v);
  if (tauriVersion() !== "../package.json") bad.push(["src-tauri/tauri.conf.json", tauriVersion()]);
  if (bad.length) {
    console.error(`Version drift (package.json is ${v}):\n` + bad.map(([f, x]) => `  ${f}: ${x}`).join("\n") + `\nRun: node scripts/version.mjs ${v}`);
    process.exit(1);
  }
  console.log(`version ${v} consistent`);
}

function bump(arg) {
  const cur = readJson("package.json").version;
  const [ma, mi, pa] = cur.split(".").map(Number);
  const next = arg === "major" ? `${ma + 1}.0.0` : arg === "minor" ? `${ma}.${mi + 1}.0` : arg === "patch" ? `${ma}.${mi}.${pa + 1}` : arg;
  if (!SEMVER.test(next)) throw new Error(`not a version: ${arg}`);

  const pkg = readJson("package.json");
  pkg.version = next;
  writeJson("package.json", pkg);

  const lock = readJson("package-lock.json");
  lock.version = next;
  if (lock.packages?.[""]) lock.packages[""].version = next;
  writeJson("package-lock.json", lock);

  const relay = readJson("sync-relay/package.json");
  relay.version = next;
  writeJson("sync-relay/package.json", relay);

  const tauri = readJson("src-tauri/tauri.conf.json");
  tauri.version = "../package.json";
  writeJson("src-tauri/tauri.conf.json", tauri);

  writeFileSync("Cargo.toml", read("Cargo.toml").replace(/(\[workspace\.package\][^[]*?\nversion = ")[^"]+(")/, `$1${next}$2`));
  execSync("cargo update --workspace --offline", { stdio: "inherit" });

  console.log(`\n${cur} -> ${next}. Add a CHANGELOG.md entry (Keep a Changelog), then: git commit -am "Release v${next}" && git tag v${next}`);
}

const arg = process.argv[2];
if (!arg || arg === "--check") check();
else bump(arg);
