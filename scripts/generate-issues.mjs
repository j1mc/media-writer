#!/usr/bin/env node
// Auto issue generation: turns a JSON list of findings into GitHub issues.
// Dry run by default. Pass --apply to create issues with the gh CLI.
//
// Input (file path argument, or stdin): [{ "title": "...", "body": "...", "labels": ["..."] }]
// Usage: node scripts/generate-issues.mjs findings.json [--repo owner/name] [--apply]
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const repoIdx = args.indexOf("--repo");
const repo = repoIdx >= 0 ? args[repoIdx + 1] : undefined;
const skip = new Set(repoIdx >= 0 ? [repoIdx, repoIdx + 1] : []);
const file = args.find((a, i) => !a.startsWith("--") && !skip.has(i));

const findings = JSON.parse(readFileSync(file ?? 0, "utf8"));
if (!Array.isArray(findings)) {
  console.error("Input must be a JSON array of findings.");
  process.exit(1);
}

const ghArgs = (...a) => (repo ? [...a, "--repo", repo] : a);
const existing = new Set();
if (apply) {
  const out = execFileSync(
    "gh",
    ghArgs("issue", "list", "--state", "open", "--limit", "500", "--json", "title"),
    { encoding: "utf8" },
  );
  for (const i of JSON.parse(out)) existing.add(i.title);
}

for (const f of findings) {
  if (!f.title || !f.body) {
    console.error("Skipping a finding without title or body.");
    continue;
  }
  if (existing.has(f.title)) {
    console.log(`exists: ${f.title}`);
    continue;
  }
  if (!apply) {
    console.log(`would create: ${f.title}`);
    continue;
  }
  const a = ["issue", "create", "--title", f.title, "--body", f.body];
  for (const l of f.labels ?? []) a.push("--label", l);
  console.log(execFileSync("gh", ghArgs(...a), { encoding: "utf8" }).trim());
}
