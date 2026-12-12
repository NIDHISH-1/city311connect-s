# City 311 Connect

A static, zero-dependency vanilla JS dashboard for morning 311 operations triage. It supports one core decision: **which agency (or agency + problem) desk to review first** based on default **% unresolved** ranking (with options to sort by unresolved count or oldest unresolved age), while flagging sample limits, single-day changes, and cross-borough differences.

## Run locally

```sh
python -m http.server 8000 --bind 127.0.0.1
```

Open `http://127.0.0.1:8000/` for the public landing page (`index.html`), click **Authority Portal Login** (`login.html`, frontend-only hackathon demo credentials `authority@city311.demo` / `City311Demo!2026` — not production security) to open the Authority Operations Command Center (`dashboard.html`). The dashboard loads `data/requests.csv` (`8,000` NYC 311 rows) automatically, and **Upload CSV** in the top header lets you inspect another extract locally in the browser. Expected CSV columns (case-insensitive, NYC Open Data aliases supported) are `Unique Key`, `Created Date`, `Closed Date`, `Agency`, `Problem` (`Complaint Type`), `Borough`, and `Status`. Both US (`MM/DD/YYYY hh:mm:ss AM/PM`) and ISO (`YYYY-MM-DDTHH:MM:SS.sss` with optional trailing `Z`) timestamps without numeric timezone offsets are accepted; unreadable dates are flagged and excluded from day charts, ages, and close-time stats. If a load fails, the status line names the missing column or bad row and previously loaded data stays visible.

## Panels

- **Status, Quality Notes & Shift Briefing**: Shows loaded row count, the latest date (`asOf`), clickable data-quality notes (blank closed date, unreadable created/closed date, negative close times, unspecified borough, status/date mismatch) that filter the **Request log** when clicked, and **Copy shift briefing** with a collapsible preview (`shiftBriefing()`).
- **Totals**: Matching request count and **Median time to close (closed requests only)** with `p90` and closed `n`.
- **Review first**: Ranks groups (`>= 20` requests; smaller groups counted below the table) by **Share unresolved**, **Unresolved count**, or **Oldest unresolved age**, grouped by **Agency** or **Agency + problem**. Responds to the **Borough** and **Problem** filters. Activating a row focuses the **Request log** on that group's unresolved rows, sorted oldest first (`Age (days)` descending).
- **Compare boroughs**: Shows `% unresolved` bars (`0–100%`), request/unresolved counts, median/p90 close hours, `closed n`, and **NYPD share** (hidden when **Compare within** selects an agency). Respects **Problem** and ignores **Borough**; clicking a borough filters the page to it.
- **Changes worth checking**: Compares each sampled day against the mean of the other days within the whole-file common created-time window (`>= 50` requests and `>= 2×` `max(baseline, 1)` across `>= 3` sampled days; counts `< 100` are tagged `lead, not a finding`). Filters apply within that fixed window. Clicking a row focuses the **Request log** on that day + problem within the common window and offers a copyable handoff note.
- **Charts & Request log**: **Requests by borough** (raw counts) and **Requests by day within the common window** (zero-based, weekday labels, cut to `12:00 AM–4:33 AM` on the sample, computed once from the whole file before Borough/Problem filters), plus a sortable, paginated request table with **Age (days)**, focus banner + **Clear**, **Copy** handoff sentence, and **Download CSV** (`\r\n`, RFC-4180 quoting, `= + - @` neutralization).
- **What this can and can't tell you**: Collapsible (`<details open>`) panel computing days, per-day created-time windows, `asOf`, quality counts, fixed caveats, and next steps.

## Definitions

- **Latest date (`asOf`)**: Latest `Created Date` or `Closed Date` in the loaded file (`Dec 4, 2026` in the sample). Unresolved ages are measured against `asOf`, never the current wall-clock date.
- **Unresolved**: `Status` (trimmed, lowercased) is not `"closed"`, **or** `Closed Date` is blank/unparseable (`296` rows in the sample).
- **Median / p90 close time**: Linear-interpolated 50th and 90th percentiles over rows with valid `Closed Date >= Created Date` (`n = 7,732`, median `3.7 h`, p90 `308.0 h`; `257` blank closed dates and `11` negative close times are excluded from close-time stats).

## Limits

The bundled extract holds only the first `2,000` requests of `4` days (`Aug 4, 12, 21, 30, 2026`). Only `12:00 AM–4:33 AM` is covered across all `4` days; counts are not adjusted for population or full-day volume.

## Tests

```sh
node tests/run-all.mjs
```

Runs `tests/make-fixtures.mjs` and all `tests/*.test.mjs` scripts using Node built-ins only. See [tests/README.md](tests/README.md) for fixture details.

## Data source and terms

Bundled sample and public-use terms are documented in [DATA_SOURCE.md](DATA_SOURCE.md).
