# Prepare a release request for approval

Goal: `<app or component>` is ready to release, and the owner must give an
explicit OK for each publish request before anything runs.

Steps:

1. Gather the evidence first: the passing CI run ids, what changed since the
   last release, and any known issues. Mark unproven items as unproven.
2. Write the draft request for the owner: what will be published, by which
   workflow (`release.yml`, `windows-release.yml`,
   `windows-winget-publish.yml`, `bootc-migrate-release.yml`), and with what
   version.
3. Run a release workflow only after the owner approves that specific run.
   Publishing needs the owner's explicit OK for each request.
4. After approval, run only the workflow that was approved, and record the
   run id in the release notes or issue.

Done looks like: the owner approved a specific request, the approved workflow
ran to success, and the run id is recorded.