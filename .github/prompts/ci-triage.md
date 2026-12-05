# Triage a failed CI run

Goal: the run `<run id or URL>` on `<branch>` failed, and the next step should
be a fix or a rerun with evidence, not a guess.

Steps:

1. Read the failing job log and find the first error, not the last. Note the
   step name and the exact error text.
2. Check whether the failure is new: look at the previous runs on the same
   branch and on the base branch.
3. Decide which case it is:
   - A flake or infrastructure problem: rerun, and record both run ids.
   - A real failure from a recent change: fix the cause in the change, do not
     patch the workflow to hide it.
   - A failure that needs hardware a hosted runner cannot provide: use other
     hardware only with evidence that a hosted runner cannot do the job.
4. Never bypass a check to make the run green. If the only way forward is to
   change the check, say so and stop.

Done looks like: the failure is explained with the run id and error text, and
either a fix or a rerun with recorded evidence follows.