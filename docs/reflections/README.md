# Reflection log

This directory holds short notes on what worked, what failed, and what to
change after a task, pull request, or build failure. These notes close the
feedback loop for contributors and coding agents so the same problem does not
happen twice.

## How to add a reflection

1. Create one Markdown file per entry in this directory. Name it
   `YYYY-MM-DD-<short-topic>.md` (for example,
   `2026-12-05-windows-catalog-sync.md`).
2. Keep one entry per file so parallel pull requests do not conflict on a
   single log file.
3. Use the status words from [`AGENTS.md`](../../AGENTS.md): **proven** (with a
   run id, log, or opened screenshot), **unproven**, or **not run**.
4. Keep the prose short and plain so the STE check passes with the same root
   budget (`0`).
5. Never write secrets, tokens, keys, or private user data in an entry.

## Entry template

```markdown
# <Short title>

- **Date:** YYYY-MM-DD
- **Work:** #<issue or PR number>
- **Outcome:** proven | unproven | not run (include run id or link)

## What worked

- One or two short facts about what went right.

## What failed or slowed work

- The failure, surprise, or extra step, with evidence.

## Follow-up action

- The rule, test, check, or issue that stops this from happening again.
```

## Close the loop

A reflection helps only when it leads to a change. When an entry finds a
missing check, a stale doc, or a gap in [`AGENTS.md`](../../AGENTS.md), open an
issue or send a fix. When the same failure shows up in more than one entry, add
a test or CI rule so the repository catches it next time.
