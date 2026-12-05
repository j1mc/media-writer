# Change classification

This document sorts changes in this repository into four risk tiers. Each tier
sets the checks, evidence, and approval a pull request needs before merge.

These rules match [`AGENTS.md`](../AGENTS.md) and the subtree guides in
`windows/`, `macos/`, `iso-builder/`, and `bootc-migrate/`. A subtree
`AGENTS.md` wins inside its own directory. This document guides review and does
not replace branch rules or the merge queue.

## Classification rules

- A pull request that touches paths in more than one tier uses the highest tier.
- If a change does not fit a tier clearly, place it in the next higher tier.
- Mark every verification claim as **proven**, **unproven**, or **not run**,
  as `AGENTS.md` states. A **proven** claim needs a run ID, and UI changes
  need inspected screenshots.
- Use hosted GitHub runners first. Use other hardware only with evidence that a
  hosted runner cannot run the check.

## Tier summary

| Tier | Risk level | Typical scope | Required approval |
|---|---|---|---|
| Tier 1 | Low | Docs, prose fixes, unit tests, `.ste-budget` drops | Standard review and merge queue |
| Tier 2 | Standard | App UI, helper features, `brand/apply.py` syncs | Maintainer review, tree CI, merge queue |
| Tier 3 | High | Disk/boot engines, catalog gates, pins, CI, live web | Maintainer review, domain proof, merge queue |
| Tier 4 | Restricted | Releases, publishes, signature keys, secrets, cross-org drafts | Explicit owner approval per request |

## Tier 1: Low risk

Scope:

- Markdown files in `docs/`, `README.md`, and subtree docs or roadmaps.
- Unit tests that do not alter app or engine behavior.
- A lower `.ste-budget` count after prose fixes.

Requirements:

- Pass `ste.yml`, `brand.yml`, `actionlint.yml`, and `actions-security.yml`.
- Keep `.ste-budget` at `0` at the root and never raise it in any tree.
- Run local unit tests for any touched test suite.

## Tier 2: Standard risk

Scope:

- App UI and non-destructive code in `linux/`, `macos/macos-app/`,
  `windows/shell/`, and `iso-builder/native/`.
- Non-destructive subcommands in `helper/` (`catalog`, `drives`, `medium`).
- Brand updates in `brand/brand.json` applied with `python3 brand/apply.py`.

Requirements:

- Pass the matching tree workflow (`linux.yml`, `helper.yml`,
  `macos-bootsahi-app-build.yml`, `windows-ci.yml`, or `iso-builder-ci.yml`).
- Keep `python3 brand/apply.py --check` and `python3 -m pytest -q brand` green.
- Update user docs when a screen, step, or supported system changes. Put the
  update in the same PR or in a linked PR.

## Tier 3: High risk

Scope:

- Disk, partition, bootloader, Secure Boot, and OS migration engines:
  `bootc-migrate/`, `windows/app/` deployer and BCD code,
  `macos/bootstrap-image/`, `macos/components/bootsahi-agent/`,
  `iso-builder/safedrives/`, and `helper/` raw-write paths.
- Shared catalog gates and trust lists: `catalog/catalog.json` (`status`,
  `verified`, `trustedSigners`), `catalog/schema/catalog.schema.json`, and
  projections (`windows/app/catalog_sync.py`, `macos/scripts/sync-catalog.py`).
- Pinned engine revisions: `macos/bootstrap-image/fisherman.rev`,
  `windows/fisherman`, and the `tacklebox` pin in `iso-builder/native/go.mod`.
- Live browser builder and relay code: `iso-builder/app/` and
  `iso-builder/worker/` (each push to `main` deploys them).
- Repository workflows and security pins: `.github/workflows/*.yml`,
  `.github/workflows/actions.lock`, and `.github/actionlint.yaml`.

Requirements:

- Maintainer review with explicit evidence for the touched risk area.
- Run `catalog/scripts/validate-catalog.py` and consumer `--check` scripts after
  any catalog edit. Never set `status: green` or `verified: true` without a
  linked green E2E or harness run (`catalog/README.md`, `macos/AGENTS.md`).
- Treat `fisherman` re-pins as a maintainer decision (`macos/AGENTS.md`), and
  pin only commits on `dev`.
- Pass `actionlint.yml` and `actions-security.yml` on workflow edits, and read
  non-required OS-native jobs (`native-windows`, `native-macos`, `e2e`) before
  merge.

## Tier 4: Restricted (owner approval required)

Scope:

- Publish and release workflows: `.github/workflows/release.yml`,
  `.github/workflows/windows-release.yml`,
  `.github/workflows/windows-winget-publish.yml`, and
  `.github/workflows/bootc-migrate-release.yml`.
- Secrets, GitHub environments, signature or notarization keys, and package
  visibility.
- Posts or edits that target another organization.

Requirements:

- Explicit approval from the repository owner for each request.
- Automated agents must stop before publish, secret, key, visibility, or
  cross-org actions and prepare a draft for the owner instead.

## Disallowed actions

Never do any of these actions at any tier:

- Bypass a required check, force-push, push to another agent's branch, or skip
  the merge queue.
- Raise `.ste-budget` in any tree.
- Edit the `screenshots` branch by hand.
- Commit `iso-builder/app/**/*.wasm` build output.
- Promote an image to `status: green` or `verified: true` without a linked
  green run.
- Hard-code brand fields outside `SURFACE` in `brand/apply.py`.
