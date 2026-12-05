---
title: Change shared Media Writer branding at its source
type: pattern
layer: project
state: approved
tags: [repo:projectbluefin/media-writer, branding, product-name, app-id]
source: brand/README.md
---

For a shared product name or app ID change, edit `brand/brand.json`.
Run `python3 brand/apply.py` to update the files that use these values.
Run `python3 brand/apply.py --check` to check the result, as CI does.
See the [brand guide](../../brand/README.md) for the files that need manual
changes.
