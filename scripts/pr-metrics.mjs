#!/usr/bin/env node
// PR acceptance metric calculator for ACMM L3 feedback loops.
//
// Computes PR acceptance rate (merged / resolved), open/draft counts,
// median time to merge, and human vs. bot breakdowns from GitHub PR data
// (via `gh pr list`) or from an offline JSON snapshot.
//
// Usage:
//   node scripts/pr-metrics.mjs [--repo owner/name] [--days 30] [--limit 200] [--format markdown|json]
//   node scripts/pr-metrics.mjs --input prs.json [--days 0] [--format json]

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PR_JSON_FIELDS = [
  "number",
  "title",
  "state",
  "createdAt",
  "mergedAt",
  "closedAt",
  "author",
  "isDraft",
  "labels",
].join(",");

const USAGE = `Usage: node scripts/pr-metrics.mjs [options]

Options:
  --repo <owner/name>      GitHub repository to query (default: GITHUB_REPOSITORY or current gh repo)
  --days <n>               Lookback window in days for resolved PRs; 0 disables date filtering (default: 30)
  --limit <n>              Maximum PRs to fetch from GitHub (default: 200)
  --input <path|->         Read PR JSON array from a file or stdin ("-") instead of calling gh
  --format <markdown|json> Output format (default: markdown)
  -h, --help               Show this help message
`;

/**
 * Determine whether a PR author object represents a bot account.
 * @param {object | null | undefined} author
 * @returns {boolean}
 */
export function isBotAuthor(author) {
  if (!author || typeof author !== "object") return false;
  if (author.is_bot === true) return true;
  const login = typeof author.login === "string" ? author.login : "";
  return login.startsWith("app/") || /\[bot\]$/i.test(login);
}

/**
 * Classify a PR into "merged", "closed" (closed without merge), or "open".
 * @param {object} pr
 * @returns {"merged" | "closed" | "open"}
 */
export function classifyState(pr) {
  const state = typeof pr?.state === "string" ? pr.state.toUpperCase() : "";
  if (state === "MERGED" || pr?.mergedAt) return "merged";
  if (state === "CLOSED" || pr?.closedAt) return "closed";
  return "open";
}

/**
 * Compute the median of a numeric array, or null when empty.
 * @param {number[]} values
 * @returns {number | null}
 */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Format a ratio in [0, 1] as a percentage with one decimal place.
 * @param {number | null} rate
 * @returns {string}
 */
export function formatPercent(rate) {
  if (rate === null || !Number.isFinite(rate)) return "N/A";
  return `${(rate * 100).toFixed(1)}%`;
}

function emptyBucket() {
  return {
    total: 0,
    merged: 0,
    closedUnmerged: 0,
    open: 0,
    resolved: 0,
    acceptanceRate: null,
    acceptanceRatePercent: "N/A",
  };
}

function finalizeBucket(bucket) {
  bucket.resolved = bucket.merged + bucket.closedUnmerged;
  bucket.acceptanceRate =
    bucket.resolved > 0 ? bucket.merged / bucket.resolved : null;
  bucket.acceptanceRatePercent = formatPercent(bucket.acceptanceRate);
  return bucket;
}

function parseTimestamp(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * Compute PR acceptance metrics over an array of PR records.
 * @param {object[]} prs
 * @param {{ days?: number, now?: Date, repo?: string | null }} [options]
 */
export function computePrMetrics(prs, options = {}) {
  if (!Array.isArray(prs)) {
    throw new TypeError("PR input must be a JSON array.");
  }

  const days = options.days ?? 30;
  const now = options.now instanceof Date ? options.now : new Date();
  const repo = options.repo ?? null;
  const cutoffMs = days > 0 ? now.getTime() - days * 86_400_000 : null;

  const counts = {
    total: 0,
    merged: 0,
    closedUnmerged: 0,
    open: 0,
    draft: 0,
    resolved: 0,
  };
  const byAuthorType = {
    human: emptyBucket(),
    bot: emptyBucket(),
  };
  const mergeDurationsHours = [];

  for (const pr of prs) {
    if (!pr || typeof pr !== "object") continue;

    const kind = classifyState(pr);
    if (cutoffMs !== null && kind !== "open") {
      const refTime = parseTimestamp(pr.mergedAt ?? pr.closedAt ?? pr.createdAt);
      if (refTime === null || refTime < cutoffMs) continue;
    }

    const bucket = isBotAuthor(pr.author) ? byAuthorType.bot : byAuthorType.human;

    counts.total += 1;
    bucket.total += 1;

    if (kind === "merged") {
      counts.merged += 1;
      bucket.merged += 1;
      const createdMs = parseTimestamp(pr.createdAt);
      const mergedMs = parseTimestamp(pr.mergedAt);
      if (createdMs !== null && mergedMs !== null && mergedMs >= createdMs) {
        mergeDurationsHours.push((mergedMs - createdMs) / 3_600_000);
      }
    } else if (kind === "closed") {
      counts.closedUnmerged += 1;
      bucket.closedUnmerged += 1;
    } else {
      counts.open += 1;
      bucket.open += 1;
      if (pr.isDraft === true) {
        counts.draft += 1;
      }
    }
  }

  counts.resolved = counts.merged + counts.closedUnmerged;
  const acceptanceRate =
    counts.resolved > 0 ? counts.merged / counts.resolved : null;

  const rawMedianHours = median(mergeDurationsHours);
  const medianTimeToMergeHours =
    rawMedianHours === null ? null : Math.round(rawMedianHours * 100) / 100;

  finalizeBucket(byAuthorType.human);
  finalizeBucket(byAuthorType.bot);

  return {
    repository: repo,
    windowDays: days > 0 ? days : null,
    generatedAt: now.toISOString(),
    counts,
    acceptanceRate,
    acceptanceRatePercent: formatPercent(acceptanceRate),
    medianTimeToMergeHours,
    byAuthorType,
  };
}

/**
 * Render computed metrics as a Markdown report.
 * @param {ReturnType<typeof computePrMetrics>} metrics
 * @returns {string}
 */
export function formatMarkdown(metrics) {
  const { counts, byAuthorType } = metrics;
  const scopeParts = [];
  if (metrics.repository) scopeParts.push(`Repository: \`${metrics.repository}\``);
  scopeParts.push(
    metrics.windowDays ? `Window: last ${metrics.windowDays} days` : "Window: all fetched PRs",
  );
  const medianText =
    metrics.medianTimeToMergeHours === null
      ? "N/A"
      : `${metrics.medianTimeToMergeHours.toFixed(metrics.medianTimeToMergeHours < 1 ? 2 : 1)} h`;

  const lines = [
    "# PR Acceptance Metrics",
    "",
    scopeParts.join(" | "),
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Acceptance rate | ${metrics.acceptanceRatePercent} (${counts.merged}/${counts.resolved} resolved) |`,
    `| Merged PRs | ${counts.merged} |`,
    `| Closed without merge | ${counts.closedUnmerged} |`,
    `| Open PRs | ${counts.open} (${counts.draft} draft) |`,
    `| Total PRs | ${counts.total} |`,
    `| Median time to merge | ${medianText} |`,
    "",
    "## Breakdown by author type",
    "",
    "| Author type | Merged | Closed unmerged | Open | Acceptance rate |",
    "|---|---|---|---|---|",
    `| Human | ${byAuthorType.human.merged} | ${byAuthorType.human.closedUnmerged} | ${byAuthorType.human.open} | ${byAuthorType.human.acceptanceRatePercent} |`,
    `| Bot | ${byAuthorType.bot.merged} | ${byAuthorType.bot.closedUnmerged} | ${byAuthorType.bot.open} | ${byAuthorType.bot.acceptanceRatePercent} |`,
    "",
  ];
  return lines.join("\n");
}

function parseIntOption(flag, raw, { min }) {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    throw new Error(`${flag} expects an integer >= ${min}.`);
  }
  const value = Number.parseInt(raw, 10);
  if (value < min) {
    throw new Error(`${flag} expects an integer >= ${min}.`);
  }
  return value;
}

/**
 * Parse CLI arguments into an options object.
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const opts = {
    repo: process.env.GITHUB_REPOSITORY || null,
    days: 30,
    limit: 200,
    input: null,
    format: "markdown",
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--repo") {
      const value = argv[++i];
      if (!value || !REPO_PATTERN.test(value)) {
        throw new Error("--repo must be in owner/name format.");
      }
      opts.repo = value;
    } else if (arg === "--days") {
      opts.days = parseIntOption("--days", argv[++i], { min: 0 });
    } else if (arg === "--limit") {
      opts.limit = parseIntOption("--limit", argv[++i], { min: 1 });
    } else if (arg === "--input") {
      const value = argv[++i];
      if (!value) {
        throw new Error("--input requires a file path or '-'.");
      }
      opts.input = value;
    } else if (arg === "--format") {
      const value = argv[++i];
      if (value !== "markdown" && value !== "json") {
        throw new Error("--format must be 'markdown' or 'json'.");
      }
      opts.format = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (opts.repo && !REPO_PATTERN.test(opts.repo)) {
    throw new Error("Repository must be in owner/name format.");
  }

  return opts;
}

export function fetchPrs(
  repo,
  limit,
  { exec = execFileSync, warn = console.error } = {},
) {
  const args = [
    "pr",
    "list",
    "--state",
    "all",
    "--limit",
    String(limit),
    "--json",
    PR_JSON_FIELDS,
  ];
  if (repo) {
    args.push("--repo", repo);
  }
  const output = exec("gh", args, {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
  const prs = JSON.parse(output);
  if (Array.isArray(prs) && prs.length >= limit) {
    warn(
      `warning: fetched ${prs.length} PRs (= --limit); older open or resolved PRs may be missing. Raise --limit.`,
    );
  }
  return prs;
}

export function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const prs = opts.input
    ? JSON.parse(readFileSync(opts.input === "-" ? 0 : opts.input, "utf8"))
    : fetchPrs(opts.repo, opts.limit);

  const metrics = computePrMetrics(prs, {
    days: opts.days,
    repo: opts.repo,
  });

  if (opts.format === "json") {
    process.stdout.write(`${JSON.stringify(metrics, null, 2)}\n`);
  } else {
    process.stdout.write(formatMarkdown(metrics));
  }
  return 0;
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  try {
    process.exitCode = main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  }
}
