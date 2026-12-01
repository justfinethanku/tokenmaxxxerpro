// Buyer journey over HTTP against a running server (default
// http://127.0.0.1:3100). Run it against the standalone build that
// run.sh starts, with the PayPal stand-in loaded, so no real payment and no
// network call is made. Prints one line per step and, on GitHub, a table in
// the job summary. Exits 1 if any step fails.
import { appendFileSync } from "node:fs";

const base = process.env.FULFILLMENT_BASE_URL ?? "http://127.0.0.1:3100";
const results = [];

async function step(flow, name, fn) {
  try {
    const detail = await fn();
    results.push({ flow, name, ok: true, detail: detail ?? "" });
  } catch (error) {
    results.push({ flow, name, ok: false, detail: error.message });
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

async function post(path, body) {
  const response = await fetch(new URL(path, base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
}

async function download(url, { tierId }) {
  const response = await fetch(new URL(url, base));
  const bytes = Buffer.from(await response.arrayBuffer());
  expect(response.status === 200, `download HTTP ${response.status}: ${bytes.toString("utf8", 0, 200)}`);
  expect(response.headers.get("content-type") === "application/pdf", `content-type ${response.headers.get("content-type")}`);
  const disposition = response.headers.get("content-disposition") ?? "";
  expect(disposition.includes(`tokenmaxxerpro-${tierId}-protocol-`), `content-disposition ${disposition}`);
  expect((response.headers.get("cache-control") ?? "").includes("no-store"), "download is cacheable");
  expect(bytes.subarray(0, 5).toString() === "%PDF-", "body is not a PDF");
  expect(bytes.length > 5_000, `PDF only ${bytes.length} bytes`);
  return `${bytes.length} byte PDF`;
}

const task = "Write a release checklist for a fulfillment smoke test.";

await step("site", "Home page renders", async () => {
  const response = await fetch(new URL("/", base));
  const html = await response.text();
  expect(response.status === 200, `HTTP ${response.status}`);
  expect(html.includes("TokenMaxxer"), "page does not name TokenMaxxer");
  return `HTTP 200, ${html.length} bytes`;
});

let freeUrl;
await step("free", "Free protocol issues a signed link", async () => {
  const { status, json, text } = await post("/api/protocol/free", { task, operator: "Report Operator" });
  expect(status === 200, `HTTP ${status}: ${text.slice(0, 200)}`);
  expect(typeof json?.downloadUrl === "string" && json.downloadUrl.startsWith("/api/protocol/download?token="), "no downloadUrl");
  freeUrl = json.downloadUrl;
  return "HTTP 200";
});

await step("free", "Free link downloads the PDF", async () => {
  expect(freeUrl, "no link from the previous step");
  return download(freeUrl, { tierId: "free" });
});

for (const [label, body] of [
  ["emoji", { task: "Launch the rocket 🚀 protocol now.", operator: "Report Operator" }],
  ["Chinese", { task: task, operator: "张伟" }],
]) {
  await step("free", `Free PDF with ${label} text downloads`, async () => {
    const { status, json, text } = await post("/api/protocol/free", body);
    expect(status === 200, `issue HTTP ${status}: ${text.slice(0, 200)}`);
    return download(json.downloadUrl, { tierId: "free" });
  });
}

await step("free", "Text the fonts cannot draw is refused before a link", async () => {
  const { status, json } = await post("/api/protocol/free", { task: "Draft a useful protocol ا now.", operator: "علي" });
  expect(status === 400, `HTTP ${status}`);
  expect(!json?.downloadUrl, "a link was issued");
  expect(/cannot be embedded/.test(json?.error ?? ""), `error ${json?.error}`);
  return "HTTP 400";
});

await step("links", "Tampered link is refused", async () => {
  expect(freeUrl, "no link to tamper with");
  const token = new URL(freeUrl, base).searchParams.get("token");
  const [payload, signature] = token.split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  const forged = Buffer.from(JSON.stringify({ ...claims, tierId: "pro" })).toString("base64url");
  const response = await fetch(new URL(`/api/protocol/download?token=${encodeURIComponent(`${forged}.${signature}`)}`, base));
  expect(response.status === 401, `forged pro link got HTTP ${response.status}`);
  return "HTTP 401";
});

await step("links", "Missing token is refused", async () => {
  const response = await fetch(new URL("/api/protocol/download", base));
  expect(response.status === 400, `HTTP ${response.status}`);
  return "HTTP 400";
});

for (const tierId of ["sprint", "pro"]) {
  let orderId;
  await step("paid", `${tierId}: order is created`, async () => {
    const { status, json, text } = await post("/api/paypal/create-order", { tierId, task, operator: "Report Operator" });
    expect(status === 200, `HTTP ${status}: ${text.slice(0, 200)}`);
    expect(typeof json?.orderId === "string", "no orderId");
    orderId = json.orderId;
    return orderId;
  });
  await step("paid", `${tierId}: capture issues a link and the PDF downloads`, async () => {
    expect(orderId, "no order from the previous step");
    const { status, json, text } = await post("/api/paypal/capture-order", { orderId, tierId, task, operator: "Report Operator" });
    expect(status === 200, `capture HTTP ${status}: ${text.slice(0, 200)}`);
    expect(typeof json?.downloadUrl === "string", "no downloadUrl");
    return download(json.downloadUrl, { tierId });
  });
}

for (const [label, orderId] of [
  ["an underpaid capture", "WRONGAMOUNT1"],
  ["a capture for another tier", "WRONGTIER1"],
  ["a capture still pending", "PENDING1"],
]) {
  await step("paid", `No link for ${label}`, async () => {
    const { status, json } = await post("/api/paypal/capture-order", { orderId, tierId: "sprint", task, operator: "Report Operator" });
    expect(!json?.downloadUrl, `a link was issued (HTTP ${status})`);
    expect(status >= 400, `HTTP ${status}`);
    return `HTTP ${status}`;
  });
}

await step("paid", "Free tier cannot go through capture", async () => {
  const { status, json } = await post("/api/paypal/capture-order", { orderId: "FREEORDER1", tierId: "free", task });
  expect(status === 400 && !json?.downloadUrl, `HTTP ${status}`);
  return "HTTP 400";
});

await step("paid", "Order ID with URL syntax is refused", async () => {
  const { status, json } = await post("/api/paypal/capture-order", { orderId: "../../v1/x", tierId: "sprint", task });
  expect(status === 400 && !json?.downloadUrl, `HTTP ${status}`);
  return "HTTP 400";
});

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"}  [${r.flow}] ${r.name}${r.detail ? ` — ${r.detail}` : ""}`);
}
console.log(`\n${results.length - failed.length}/${results.length} steps passed against ${base}`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = results
    .map((r) => `| ${r.ok ? "✅" : "❌"} | ${r.flow} | ${r.name} | ${String(r.detail).replace(/\|/g, "\\|").slice(0, 160)} |`)
    .join("\n");
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Buyer journey: ${results.length - failed.length}/${results.length} steps passed\n\n| | Flow | Step | Detail |\n|---|---|---|---|\n${rows}\n\n`,
  );
}

process.exit(failed.length ? 1 : 0);
