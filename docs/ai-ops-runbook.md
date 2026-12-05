# Observability runbook

Use this guide to investigate a failed check or an unexpected change from an
automated task in Bluefin Media Writer.

## Find the signal

- For a pull request, open **Checks**. For a problem on `main`, open
  [Actions](https://github.com/projectbluefin/media-writer/actions) and select
  the workflow and branch. Open the run for the commit in question.
- The [CI alert workflow](../.github/workflows/ci-alert.yml) opens or reopens
  an issue when a selected workflow fails on a push or schedule on `main`.
  Start with the run link in the issue. If there is no alert, check Actions
  for the run result.
- For a change made by an agent, start with the issue and its pull request.
  Compare the requested scope with the changed files and the check results.

## Record what happened

1. Record the run link and ID, commit SHA, job and step names, and the first
   error that explains the failure. Note the platform or test case if the run
   covers more than one.
2. Compare the result with the last run in which the same job passed. Open the
   available logs, test reports, or screenshots before you cite them. Remove
   secrets and personal data from any excerpt you share.
3. Record the user impact, the evidence, and the next step in the alert issue
   or pull request. Mark each result as **proven**, **unproven**, or
   **not run**.

## Recover and verify

- For a temporary runner or network failure, rerun the failed job if you have
  permission. Keep the run link and record the results of both runs.
- For a repeatable failure, link the fix to the report. Ask a maintainer to
  handle problems with access, signatures, or releases. Keep required checks in
  place while you investigate.
- After the fix lands, check the affected job on the current `main` commit.
  Record the successful run in the report. A successful push or scheduled run
  of the same workflow can close its alert issue. The successful run must
  match the current `main` commit.
