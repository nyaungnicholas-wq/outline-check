# Outline Check

**Live site:** https://outline-check.vercel.app

Built by [Nicholas Nyaung](https://github.com/nyaungnicholas-wq), a high school student in Chino Hills, California. Contact: nyaungnicholas@gmail.com or [nicholasnyaung.com](https://nicholasnyaung.com). An AI coding tool wrote much of the code.

An interactive 3D map that checks whether a home's public outline is good enough to simulate a fire there. It covers 1,851 real buildings in one part of Chino Hills, California.

Unofficial student concept. Not made by or for any insurance company.

## Run it

    python serve.py

Open http://localhost:8493. Nothing to install: the site is plain HTML, CSS and JavaScript, and the map library is included.

## What it finds

| Result | Homes |
|---|---|
| Outlines pass (50% overlap or more) | 1,325 |
| Attached homes that pass as one building | 176 |
| Outlines disagree | 75 |
| Missing from Microsoft | 275 |

Checking outlines one by one flags 523 homes. Joining units that share walls first clears 175 of those and adds 2 new ones, which leaves 350, or 33.1% fewer. Grouping cannot fix the 275 missing outlines, so the flags it can affect fall from 248 to 75. Fewer flags is not proof of accuracy.

A 2018 laser scan then acts as a third witness for those 350 homes:

| The scan | Homes |
|---|---|
| Shows a roof where Microsoft has no outline | 273 |
| Fits the county outline clearly better | 54 |
| Fits the Microsoft outline clearly better | 2 |
| Shows the same roofs, split differently | 19 |
| Is unclear, or shows no roof | 2 |

So 329 of the 350 come with a suggested fix. A person still decides.

## Folders

| Folder | What it holds |
|---|---|
| `site/` | The finished website. This is the only folder to publish. |
| `pipeline/check.py` | The original checker. Its rules and results have not changed since version 1. |
| `pipeline/fetch.py`, `build.py`, `grid.py` | Download the public data and measure every home. |
| `pipeline/private/` | Raw downloads, including county parcel numbers. Never published, ignored by git. |
| `tests/` | Data tests and browser tests. |
| `docs/` | How it works, data sources, data sources and limits. |

## Rebuild the data

    python -m venv .venv
    .venv\Scripts\pip install -r pipeline/requirements.txt
    .venv\Scripts\python pipeline/check.py
    .venv\Scripts\python pipeline/fetch.py
    .venv\Scripts\python pipeline/build.py

`fetch.py` downloads about 110 MB of laser data plus photos. `build.py` takes about a minute. The outline file itself (`private/outlines-sample.json`) came from two public map services listed in `docs/DATA.md` and is not in git.

## Test

    python tests/test_data.py
    node tests/test_browser.mjs

The browser tests need the site running and the `playwright` package. They click every control, open 24 homes across all results, run the demo, try a phone size, and block every outside server to check that the site still works.

## Put it online

Upload the `site/` folder to any free static host, such as GitHub Pages, Cloudflare Pages or Netlify. There is no build step, server, key or account. It is about 48 MB. The page asks search engines not to list it.

**Before making it public,** read "Permissions to check" in `docs/DATA.md`.
