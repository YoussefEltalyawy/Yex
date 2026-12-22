// Builds the iPhone app on Codemagic, but only when GitHub never gave the "iPhone app" run a Mac.
// Started by .github/workflows/codemagic-backup.yml after that run ends without success.
import fs from "node:fs";

const { GITHUB_REPOSITORY: repo, GH_TOKEN, RUN_ID, CODEMAGIC_TOKEN, CODEMAGIC_APP_ID } = process.env;
const GITHUB = process.env.GITHUB_API_URL ?? "https://api.github.com";
const CODEMAGIC = process.env.CODEMAGIC_URL ?? "https://codemagic.io";
const POLL_MS = Number(process.env.POLL_MS ?? 30_000);
const MAX_POLLS = 180; // 90 minutes, queueing included
const CONTEXT = "Codemagic iPhone build";

async function request(url, headers, body) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...headers },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) throw Object.assign(new Error(`${new URL(url).pathname} returned HTTP ${res.status}`), { status: res.status });
  return res.json();
}
const github = (path, body) => request(`${GITHUB}/repos/${repo}${path}`, { Authorization: `Bearer ${GH_TOKEN}` }, body);
const codemagic = (path, body) => request(`${CODEMAGIC}/api/v3${path}`, { "x-auth-token": CODEMAGIC_TOKEN }, body);

/** Why Codemagic should not build this run, or null when it should. */
async function reasonToSkip(run) {
  const { jobs } = await github(`/actions/runs/${RUN_ID}/jobs`);
  if (jobs.some((j) => j.steps?.length)) return "GitHub did get a Mac, so the failure is in the build itself. Codemagic would fail too.";
  const latest = (await github(`/actions/workflows/${run.workflow_id}/runs?branch=${run.head_branch}&per_page=1`)).workflow_runs[0];
  if (latest && latest.id !== run.id) return "A newer iPhone build exists and covers this one.";
  if (latest && latest.status !== "completed") return "GitHub is already trying this build again.";
  const { statuses } = await github(`/commits/${run.head_sha}/status`);
  const earlier = statuses.find((s) => s.context === CONTEXT);
  // "error" means Codemagic never produced a result, so another try is fine.
  if (earlier && earlier.state !== "error") return `Codemagic already has this version (${earlier.state}).`;
  if (!CODEMAGIC_TOKEN) return "The CODEMAGIC_TOKEN secret is not set yet.";
  return null;
}

async function findApp() {
  if (CODEMAGIC_APP_ID) return CODEMAGIC_APP_ID;
  const { data } = await codemagic("/user/apps?page_size=100");
  const name = repo.split("/")[1].toLowerCase();
  const active = data.filter((a) => !a.archived);
  const app = active.find((a) => a.name.toLowerCase() === name) ?? active.find((a) => a.name.toLowerCase().includes(name));
  // This log is public: say how many apps there are, not what they are called.
  if (!app) throw new Error(`No Codemagic app matches "${name}" (${active.length} active, ${data.length} in total). Add it, or set CODEMAGIC_APP_ID.`);
  return app.id;
}

async function waitFor(id) {
  for (let i = 0; i < MAX_POLLS; i++) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    try {
      const { data } = await codemagic(`/builds/${id}`);
      if (["finished", "failed", "canceled", "timeout", "skipped"].includes(data.status)) return data;
    } catch (e) {
      // A new build answers 404 for a moment, and one bad reply shouldn't lose the build.
      if (e.status === 401 || e.status === 403) throw e;
      console.log(`Still waiting: ${e.message}`);
    }
  }
  throw new Error("Codemagic took too long.");
}

const run = await github(`/actions/runs/${RUN_ID}`);
const skip = await reasonToSkip(run);
if (skip) {
  console.log(`::notice::Not building on Codemagic. ${skip}`);
  process.exit(0);
}

const mark = (state, description) => github(`/statuses/${run.head_sha}`, { state, context: CONTEXT, description });
try {
  const app = await findApp();
  // Marked before starting, so a second run can never start the same version again.
  await mark("pending", "GitHub had no free Mac; building on Codemagic");
  const { data } = await codemagic(`/apps/${app}/builds`, { workflow_id: "ios-ipa", branch: run.head_branch });
  console.log(`Started Codemagic build ${data.id}`);
  const build = await waitFor(data.id);
  const ipa = build.artifacts.find((a) => a.name.endsWith(".ipa"));
  if (ipa) {
    const res = await fetch(ipa.short_lived_download_url);
    if (!res.ok) throw new Error(`Downloading the app returned HTTP ${res.status}`);
    fs.mkdirSync("codemagic", { recursive: true });
    fs.writeFileSync(`codemagic/${ipa.name.split("/").pop()}`, Buffer.from(await res.arrayBuffer()));
  }
  const steps = await codemagic(`/builds/${data.id}/actions?page_size=100`).then((r) => r.data, () => []);
  for (const s of steps) console.log(`  ${s.status ?? "not run"}: ${s.name}`);
  if (build.failure_message) console.log(`Reason: ${build.failure_message}`);
  const ok = build.status === "finished" && Boolean(ipa);
  // If none of our scripts ran, the trouble is on Codemagic's side or in its setup: leave room for another try.
  const ran = steps.some((s) => s.type === "script" && ["success", "failed"].includes(s.status));
  await mark(ok ? "success" : ran ? "failure" : "error", ok ? "Built and tested on Codemagic" : `Codemagic build ${build.status}`);
  console.log(`Codemagic build ${build.status}${ipa ? `, got ${ipa.name}` : ", no app file"}`);
  process.exitCode = ok ? 0 : 1;
} catch (e) {
  await mark("error", String(e.message).slice(0, 140));
  console.log(`::error::${e.message}`);
  process.exitCode = 1;
}
