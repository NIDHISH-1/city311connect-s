# 60-Second Demo Script

## Walkthrough

1. **Open the page & sign in (0:00–0:08)**
   Serve with `python -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/` (`index.html`), click **Authority Portal Login** (`login.html`), use the demo credentials (`authority@city311.demo` / `City311Demo!2026`, frontend-only demo flow), and enter the Command Center (`dashboard.html`).
   The header reports **8,000 requests loaded**, **Latest date in this file: Dec 4, 2026. Unresolved = status not Closed, or no closed date.**, and clickable data-quality notices (`257` blank closed dates, `11` negative close times, `4` unspecified boroughs, `39` status/date mismatches). **Shift briefing** summarizes the top 3 desks, the top Aug 30 change, and the sample limits. **Overview KPI cards** show `8,000` Total, `296` Open (`3.7%`), `7,704` Resolved (`Median close 3.7 h · p90 308.0 h · n = 7,732`), and `14` Agencies.

2. **Review first shows TLC and DPR on top (0:08–0:16)**
   In **Review first** (default **Group by: Agency**, **Sort by: Share unresolved**, minimum `20` requests, `3` small groups not ranked):
   - **TLC** is first at **76.9%** unresolved (`50` of `65` requests, oldest `121.7 d`, median `105.0 d`).
   - **DPR** is second at **33.8%** unresolved (`94` of `278` requests, oldest `122.0 d`, median `113.7 d`).
   - By contrast, **HPD** is **3.3%** (`31` of `935`) and **NYPD** is **0.0%** (`0` of `4,550`).

3. **Click DPR to show the 94 requests, oldest first (0:16–0:24)**
   Click **DPR** in **Review first**. The page scrolls to **Request log**, focuses the banner (`Showing 94 unresolved requests: DPR` with a **Clear** button), and sorts the log by **Age (days)** descending (oldest first), showing `Age (days)` on each unresolved row. **Download CSV** exports all `94` rows as `city311-dpr-2026-12-04.csv`.

4. **Copy the handoff sentence (0:24–0:30)**
   Under the focus banner, click **Copy** (shows `Copied` for 2 seconds) to copy the handoff sentence:
   > `DPR: 94 of 278 requests (33.8%) unresolved as of Dec 4, 2026 (latest date in file). Based on the first requests of 4 sampled days; not adjusted for population or full-day volume. Source: NYC Open Data 311.`
   Click **Clear** on the banner when ready to return to the full log.

5. **Compare boroughs with "Compare within" (0:30–0:38)**
   In **Compare boroughs**, note that across ranked boroughs **NYPD handles 37–64% of requests** (`36.9%` in Staten Island vs. `63.8%` in Bronx) and closes much faster than other agencies (`3.4–4.4 h` medians in Brooklyn, Queens, Bronx, Manhattan vs. `21.8 h` in Staten Island).
   Select **NYPD** in **Compare within**: the `NYPD share` column hides and every borough shows NYPD-only counts (`BROOKLYN 1,418`, `QUEENS 1,279`, `BRONX 1,054`, `MANHATTAN 698`, `STATEN ISLAND 100`, `UNSPECIFIED 1` tagged `small sample`).

6. **Changes worth checking (0:38–0:46)**
   Aug 30 (Sun) has about 3× the requests of the other days in the same `12:00 AM–4:33 AM` window (`2,000` vs. `647` Tue Aug 4, `677` Wed Aug 12, `728` Fri Aug 21), mostly noise complaints (`Noise - Residential`: `695` vs. `119.3` avg, `5.8×`; `Noise - Street/Sidewalk`: `586` vs. `66.3` avg, `8.8×`; `Noise - Commercial`: `127` vs. `13.0` avg, `9.8×`; `Noise - Vehicle`: `61` vs. `15.0` avg, `4.1×`, tagged `lead, not a finding`); this sample cannot say why. Even when filtering by Borough or Problem, the `12:00 AM–4:33 AM` window stays fixed to the whole file. Clicking `Aug 30 (Sun) · Noise - Residential` focuses the **Request log** on those `695` requests.

7. **The limits section (0:46–0:53)**
   Expand/point to **What this can and can't tell you**: `4` days (`Aug 4, 12, 21, 30`), `2,000` requests each, `Aug 4 (12:00 AM–8:40 AM)`, `Aug 12 (12:00 AM–8:51 AM)`, `Aug 21 (12:00 AM–8:38 AM)`, `Aug 30 (12:00 AM–4:33 AM)`, fixed caveats, and **Next steps**.

8. **Verify another extract via tests (`tests/fixtures/shifted-35d.csv`, 0:53–1:00)**
   Run `node tests/run-all.mjs` (which generates `tests/fixtures/shifted-35d.csv` and loads every fixture through `board.js`). On the 35-day shifted extract, **Latest date in this file** updates to **Jan 8, 2027**, the `4` days shift 35 days forward (`Sep 8, 16, 25, Oct 4`, same `647 / 677 / 728 / 2,000` common-window counts), and unresolved count remains `296`.

---

## Likely Judge Questions

1. **Why not just rank agencies by raw unresolved count?**
   Raw counts favor high-volume desks even when nearly everything closes quickly, and tiny groups (`< 20` requests; `3` agency groups here) produce noisy percentages. Default ranking uses **% unresolved** with a `>= 20` minimum rule (surfacing TLC `76.9%` and DPR `33.8%`); age is not used for primary default ranking (only as a tie-breaker, or if you switch **Sort by** to **Oldest unresolved age**).

2. **Why median and p90 instead of mean close time?**
   311 close times are heavily right-skewed: half of closed requests finish within **3.7 h**, while the 90th percentile is **308.0 h**. A few long-running requests pull the mean up, whereas median + p90 report both typical speed and tail delays.

3. **What does "unresolved" mean, and why use the file's latest date instead of today?**
   A row is unresolved if `Status` (trimmed, lowercased) is not `"closed"` or its `Closed Date` is blank/unparseable (`296` rows). Measuring age against the file's latest timestamp (**Dec 4, 2026**) instead of today's clock keeps historical extracts reproducible and prevents stale files from falsely aging over time.

4. **How do you handle another extract (for example, direct NYC Open Data API CSV)?**
   `csv.js` matches headers case-insensitively with NYC API aliases (`unique_key`, `created_date`, `closed_date`, `complaint_type`), `counts.js` parses both US and ISO (`YYYY-MM-DDTHH:MM:SS.sss` with optional trailing `Z`) timestamps without numeric offsets, and `board.js` flags unreadable dates or reports missing columns / bad row counts in the status line while keeping previously loaded data visible.

5. **What is not covered by this dataset or dashboard?**
   The sample only captures the first `2,000` early-morning requests on `4` days in August 2026 (`12:00 AM–8:51 AM`), has no population or staff-capacity denominator, and **Compare within** only adjusts for **agency** (not problem mix within an agency, though you can combine it with the **Problem** dropdown). Close-time stats exclude `257` blank closed dates and `11` rows with `Closed Date < Created Date`.

6. **Why is the day chart different now?**
   Each sampled day is capped at `2,000` requests, so plotting full-file daily totals just shows four equal `2,000`-row bars (`flatDays`). Cutting every day to the earliest end time shared across the whole file (`12:00 AM–4:33 AM`) makes the day counts (`647`, `677`, `728`, `2,000`) comparable, and keeps the window fixed under Borough or Problem filters.

7. **Why is there no login or role-based access control?**
   This is a static, client-side tool whose CSV stays in the browser with no backend or database; authentication and access control belong to the hosting layer if deployed behind one.
