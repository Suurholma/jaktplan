# Jaktplan

A hunting map for phones. The page opens with a password; the plans and map layers inside it are encrypted.

This repository is **public**. Never put the password, or any stands, tracks, place names or map layers that are not
encrypted, in any file here.

## What is where

| File | What it is |
|---|---|
| `src/page.html` | The page itself: buttons, cards and the password box |
| `src/style.css` | Colours and layout, with the version notes at the top |
| `src/unlock.js` | Opens the encrypted data with the password |
| `src/app.js` | The app: map, wind, stands, GPS, saved positions |
| `src/vendor/` | The map library (Leaflet 1.9.4), exactly as published. To update it, change the version in `tests/package.json`, run `npm install` in `tests` and copy `leaflet.js` and `leaflet.css` from `tests/node_modules/leaflet/dist` |
| `src/sw.js` | Makes the app open without mobile coverage |
| `data/plans.enc.json` | The model's plans, encrypted |
| `data/map.enc.json` | The map layers from QGIS, encrypted |
| `data/info.json` | Two dates shown under "Om planen": when the plans were built, and when the map layers were exported |
| `build.py` | Puts all of this together |
| `tests/` | Automatic checks |
| `index.html`, `sw.js` | **Made by `build.py`. Do not edit these by hand**, the next build overwrites them |

Text such as `{{style.css}}` in the source files marks a place that the build fills in.

## Change the page

1. Edit the files in `src/`. For a new version, raise the version ("App v…") near the end of `src/app.js` and add a line to the
   notes at the top of `src/style.css`.
2. Run `python build.py`. It needs Python 3.9 or newer and nothing else, and it never asks for the password.
3. To look at it, run `python -m http.server 8000 --bind 127.0.0.1` and open <http://localhost:8000>.

## Put in new model or map data

1. Encrypt the data on your own computer, in the format below.
2. Replace `data/plans.enc.json` or `data/map.enc.json` with the new file.
3. Update the date in `data/info.json`.
4. Run `python build.py`.

The build stops without writing anything if a file is not encrypted in the right format, or if it can see that the
two files no longer open with the same key.

Each file is one JSON object. The data is JSON, compressed with gzip, then encrypted with AES-256-GCM:

| Field | `plans.enc.json` | `map.enc.json` |
|---|---|---|
| `v` | `1` | `1` |
| `aad` | `"jaktplan-v3"` | `"jaktplan-map-v1"` |
| `iv` | 12 random bytes, new every time | 12 random bytes, new every time |
| `ct` | encrypted data followed by the 16-byte GCM tag | the same |
| `salt` | at least 16 random bytes | not there |
| `iter` | PBKDF2 rounds (now 600000) | not there |

`iv`, `ct` and `salt` are written as base64. The key is made from the password (Unicode NFC, UTF-8) with
PBKDF2-SHA256, using `salt` and `iter`.

**Both files use the same key, made with the `salt` in `plans.enc.json`.** When you make new plans, keep the old password,
`salt` and `iter`, and the map file keeps working. If any of them changes, encrypt the map file again too. Otherwise
the app opens without its map layers and gives no warning. The build notices a new `salt` or `iter`, but it cannot
notice a new password.

## Publish

GitHub Pages shows what is in the root of the `main` branch.

1. Commit the source files together with the new `index.html` and `sw.js`, and open a pull request. GitHub then runs the
   checks described in `tests/README.md`.
2. Merge it. The live page changes after a minute or two.
3. Phones fetch the new version in the background the next time the app is opened with coverage, and show it the time
   after that. The version number is at the end of "Om planen".

`python build.py --check` changes nothing. It tells you whether `index.html` and `sw.js` match the source files.
