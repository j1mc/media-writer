import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  classifyState,
  computePrMetrics,
  fetchPrs,
  formatMarkdown,
  formatPercent,
  isBotAuthor,
  median,
  parseArgs,
} from "./pr-metrics.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "pr-metrics.mjs");

test("isBotAuthor identifies bot flags and bot login conventions", () => {
  assert.equal(isBotAuthor({ is_bot: true, login: "renovate" }), true);
  assert.equal(isBotAuthor({ is_bot: false, login: "app/mergeraptor" }), true);
  assert.equal(isBotAuthor({ login: "dependabot[bot]" }), true);
  assert.equal(isBotAuthor({ is_bot: false, login: "j1mc" }), false);
  assert.equal(isBotAuthor(null), false);
});

test("classifyState distinguishes merged, closed, and open PRs", () => {
  assert.equal(classifyState({ state: "MERGED" }), "merged");
  assert.equal(
    classifyState({ state: "CLOSED", mergedAt: "2026-12-01T00:00:00Z" }),
    "merged",
  );
  assert.equal(classifyState({ state: "CLOSED", mergedAt: null }), "closed");
  assert.equal(classifyState({ state: "OPEN" }), "open");
});

test("median handles empty, odd, and even arrays", () => {
  assert.equal(median([]), null);
  assert.equal(median([9, 1, 5]), 5);
  assert.equal(median([10, 2, 6, 4]), 5);
});

test("formatPercent formats ratios and null", () => {
  assert.equal(formatPercent(null), "N/A");
  assert.equal(formatPercent(0), "0.0%");
  assert.equal(formatPercent(2 / 3), "66.7%");
  assert.equal(formatPercent(1), "100.0%");
});

test("computePrMetrics computes acceptance rate, windowing, median merge time, and author breakdown", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  const sample = [
    {
      number: 1,
      state: "MERGED",
      createdAt: "2026-12-01T00:00:00Z",
      mergedAt: "2026-12-01T02:00:00Z", // 2h
      closedAt: "2026-12-01T02:00:00Z",
      author: { login: "alice", is_bot: false },
      isDraft: false,
    },
    {
      number: 2,
      state: "MERGED",
      createdAt: "2026-12-02T00:00:00Z",
      mergedAt: "2026-12-02T06:00:00Z", // 6h
      closedAt: "2026-12-02T06:00:00Z",
      author: { login: "app/mergeraptor", is_bot: true },
      isDraft: false,
    },
    {
      number: 3,
      state: "CLOSED",
      createdAt: "2026-12-03T00:00:00Z",
      mergedAt: null,
      closedAt: "2026-12-03T04:00:00Z",
      author: { login: "bob", is_bot: false },
      isDraft: false,
    },
    {
      number: 4,
      state: "OPEN",
      createdAt: "2026-12-04T00:00:00Z",
      mergedAt: null,
      closedAt: null,
      author: { login: "carol", is_bot: false },
      isDraft: true,
    },
    {
      number: 5,
      state: "MERGED",
      createdAt: "2026-10-01T00:00:00Z",
      mergedAt: "2026-10-01T01:00:00Z", // Outside 30-day window
      closedAt: "2026-10-01T01:00:00Z",
      author: { login: "alice", is_bot: false },
      isDraft: false,
    },
  ];

  const metrics = computePrMetrics(sample, {
    days: 30,
    now,
    repo: "projectbluefin/media-writer",
  });

  assert.equal(metrics.repository, "projectbluefin/media-writer");
  assert.equal(metrics.windowDays, 30);
  assert.deepEqual(metrics.counts, {
    total: 4,
    merged: 2,
    closedUnmerged: 1,
    open: 1,
    draft: 1,
    resolved: 3,
  });
  assert.equal(metrics.acceptanceRate, 2 / 3);
  assert.equal(metrics.acceptanceRatePercent, "66.7%");
  assert.equal(metrics.medianTimeToMergeHours, 4);

  assert.equal(metrics.byAuthorType.human.merged, 1);
  assert.equal(metrics.byAuthorType.human.closedUnmerged, 1);
  assert.equal(metrics.byAuthorType.human.open, 1);
  assert.equal(metrics.byAuthorType.human.acceptanceRate, 0.5);

  assert.equal(metrics.byAuthorType.bot.merged, 1);
  assert.equal(metrics.byAuthorType.bot.closedUnmerged, 0);
  assert.equal(metrics.byAuthorType.bot.acceptanceRate, 1);

  const allTime = computePrMetrics(sample, { days: 0, now });
  assert.equal(allTime.windowDays, null);
  assert.equal(allTime.counts.merged, 3);
  assert.equal(allTime.counts.resolved, 4);
  assert.equal(allTime.acceptanceRate, 0.75);
});

test("computePrMetrics counts open PRs created before the lookback window", () => {
  const now = new Date("2026-12-05T00:00:00Z");
  const sample = [
    {
      number: 10,
      state: "OPEN",
      createdAt: "2026-10-06T00:00:00Z", // 60 days before now
      mergedAt: null,
      closedAt: null,
      author: { login: "alice", is_bot: false },
      isDraft: false,
    },
    {
      number: 11,
      state: "MERGED",
      createdAt: "2026-10-06T00:00:00Z",
      mergedAt: "2026-10-06T01:00:00Z", // 60 days before now, excluded from 30d window
      closedAt: "2026-10-06T01:00:00Z",
      author: { login: "alice", is_bot: false },
      isDraft: false,
    },
  ];

  const metrics = computePrMetrics(sample, { days: 30, now });
  assert.equal(metrics.counts.open, 1);
  assert.equal(metrics.counts.merged, 0);
  assert.equal(metrics.counts.resolved, 0);
  assert.equal(metrics.counts.total, 1);
  assert.equal(metrics.byAuthorType.human.open, 1);
});

test("computePrMetrics handles empty PR list without NaN", () => {
  const metrics = computePrMetrics([], { days: 30 });
  assert.equal(metrics.counts.total, 0);
  assert.equal(metrics.acceptanceRate, null);
  assert.equal(metrics.acceptanceRatePercent, "N/A");
  assert.equal(metrics.medianTimeToMergeHours, null);
});

test("formatMarkdown renders key table metrics", () => {
  const metrics = computePrMetrics(
    [
      {
        state: "MERGED",
        createdAt: "2026-12-04T00:00:00Z",
        mergedAt: "2026-12-04T03:00:00Z",
        author: { login: "alice", is_bot: false },
      },
    ],
    { days: 7, now: new Date("2026-12-05T00:00:00Z"), repo: "org/repo" },
  );
  const md = formatMarkdown(metrics);
  assert.match(md, /org\/repo/);
  assert.match(md, /100\.0%/);
  assert.match(md, /3\.0 h/);
});

test("parseArgs parses options and rejects invalid values", () => {
  const parsed = parseArgs([
    "--repo",
    "projectbluefin/media-writer",
    "--days",
    "14",
    "--limit",
    "50",
    "--format",
    "json",
  ]);
  assert.equal(parsed.repo, "projectbluefin/media-writer");
  assert.equal(parsed.days, 14);
  assert.equal(parsed.limit, 50);
  assert.equal(parsed.format, "json");

  assert.throws(() => parseArgs(["--repo", "not-a-repo"]));
  assert.throws(() => parseArgs(["--days", "-1"]));
  assert.throws(() => parseArgs(["--limit", "0"]));
  assert.throws(() => parseArgs(["--format", "yaml"]));
  assert.throws(() => parseArgs(["--bogus"]));
});

test("CLI reads JSON from stdin with --input -", () => {
  const payload = JSON.stringify([
    {
      state: "MERGED",
      createdAt: "2026-12-04T00:00:00Z",
      mergedAt: "2026-12-04T01:30:00Z",
      author: { login: "dev", is_bot: false },
    },
    {
      state: "CLOSED",
      createdAt: "2026-12-04T00:00:00Z",
      closedAt: "2026-12-04T02:00:00Z",
      author: { login: "dev", is_bot: false },
    },
  ]);

  const stdout = execFileSync(
    process.execPath,
    [SCRIPT, "--input", "-", "--days", "0", "--format", "json"],
    { input: payload, encoding: "utf8" },
  );
  const parsed = JSON.parse(stdout);
  assert.equal(parsed.counts.merged, 1);
  assert.equal(parsed.counts.closedUnmerged, 1);
  assert.equal(parsed.acceptanceRate, 0.5);
  assert.equal(parsed.medianTimeToMergeHours, 1.5);
});

test("fetchPrs warns when fetched PR count reaches --limit", () => {
  const twoPrs = JSON.stringify([{ number: 1 }, { number: 2 }]);
  const warnings = [];
  const fakeExec = () => twoPrs;

  const atLimit = fetchPrs("org/repo", 2, {
    exec: fakeExec,
    warn: (msg) => warnings.push(msg),
  });
  assert.equal(atLimit.length, 2);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /--limit/);
  assert.match(warnings[0], /\b2\b/);

  warnings.length = 0;
  const belowLimit = fetchPrs("org/repo", 3, {
    exec: fakeExec,
    warn: (msg) => warnings.push(msg),
  });
  assert.equal(belowLimit.length, 2);
  assert.equal(warnings.length, 0);
});
