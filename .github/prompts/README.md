# Prompts catalog

Reusable prompts for agent work on this repository. Each file is one task:
open it, paste it into your agent with the placeholders filled in, and follow
the rules in [`AGENTS.md`](../../AGENTS.md) if they conflict with the prompt.

Prompts here are starting points, not permissions. Nothing in this directory
changes what an agent may do: publishing still needs the owner's explicit OK,
claims still need a run id and pictures that were opened, and checks are never
bypassed.

| Prompt | Use it for |
|---|---|
| [screenshots-refresh.md](screenshots-refresh.md) | Re-taking install guide pictures after a screen changed |
| [docs-update.md](docs-update.md) | Keeping README, docs, and the install guide true after a change |
| [release-prep.md](release-prep.md) | Preparing a release request for the owner's approval |
| [ci-triage.md](ci-triage.md) | Working out why a CI run failed and what to do next |

Add a new prompt by copying the shape of an existing file: a plain-language
goal, the steps, and what "done" looks like. Keep each prompt to one task.