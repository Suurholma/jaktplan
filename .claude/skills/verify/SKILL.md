---
name: verify
description: "Checks a change to the Jaktplan app by building it and using it at phone size. Use before saying a change is done or opening a pull request, except for changes to text files only."
---

1. Run `python build.py`, then `python build.py --check`.
2. In `tests/`, run `npm ci`, then `npm run published` and `npm run unit`. If `published` fails, stop: something unencrypted may be about to go public.
3. Run `npm run browser`. If Chromium is missing, run `npx playwright install chromium` first. If it cannot be installed, say so and let the checks on the pull request run it.
4. Use the changed part yourself in the test copy at phone size, with invented data. Try to break it: no coverage, no position, the same button twice, an old saved copy.
5. If the app reads a new data field, add it to `tests/lib/test-data.mjs`.
6. Say what you ran, what it showed and what you could not check. Real plans, GPS and iPhone behaviour can only be checked by the owner on a phone.
