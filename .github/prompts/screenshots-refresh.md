# Refresh screenshots after a screen changed

Goal: the install guide pictures for `<app or screen>` are stale because the
screen changed, and every picture must show the current screen.

Steps:

1. Confirm which screens changed and where they are documented
   (`docs/install-guide/get-media-writer.mdx`, `write-usb-stick.mdx`).
2. Take the new pictures from the CI screenshots job on a run that includes
   the change. Record the run id. Do not edit the `screenshots` branch by hand.
3. Open each new picture and look at it before using it. A picture you have
   not opened does not count as evidence.
4. Replace the old files in tuna-os/docs `static/img/guide/` and keep the
   credits page true.
5. Mark anything you could not verify as unproven.

Done looks like: every guide page shows current pictures, each with a run id,
and the old pictures are gone.