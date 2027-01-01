# Checks for the Jaktplan app

GitHub runs these on every pull request and every push to `main` (`.github/workflows/checks.yml`).

| Check | What it does |
|---|---|
| `npm run published` | Every file in the repository: no coordinates, map files, pictures or unencrypted data, and both encrypted blocks in `index.html` are well formed. |
| `npm run unit` | Gives the check above broken pages and files, to see that it reports each one. Also compares the map library in `src/vendor` with the official package. |
| `npm run browser` | Opens a test copy of the page at phone size: password, remembering and locking, all 768 combinations of wind, strength, temperature, drive and plan, 4 to 10 hunters, and opening with weak or no coverage, without a forecast and after a failed start, and which day it opens on. |

Run them on your own computer (Node 22 or newer), from this folder:

    npm ci
    npx playwright install chromium
    npm test

`APP_DIR=/some/folder npm run browser` tests the page in another folder.

The browser tests never see the real data and do not need the password. They swap both encrypted blocks for invented data
(`lib/test-data.mjs`, a square in the sea), encrypted with a throwaway password, in memory only. So they check the app's code,
not the real plans. When the app starts to read a new field, add it to `lib/test-data.mjs`.
