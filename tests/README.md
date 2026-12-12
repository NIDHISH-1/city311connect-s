# Test Fixtures

The CSV files in `tests/fixtures/` are derived deterministically from `data/requests.csv` (which is never modified) and are gitignored.

## Regenerating fixtures

```sh
node tests/make-fixtures.mjs
```

## Fixture descriptions

- `iso-api.csv`: Columns renamed to NYC Open Data API style (`unique_key`, `created_date`, `closed_date`, `agency`, `complaint_type`, `borough`, `status`) with timestamps formatted as ISO-8601 (`YYYY-MM-DDTHH:mm:ss.000`).
- `shifted-35d.csv`: All Created and Closed dates shifted forward by 35 days while preserving time of day.
- `blank-closed-extra.csv`: First 50 rows with `Status === "Closed"` have `Closed Date` cleared.
- `reordered-extra-cols.csv`: Reordered columns, two extra columns (`Latitude`, `Longitude`), and lowercased `Borough` values.
- `quoted-fields.csv`: Five chosen rows (`0, 10, 20, 30, 40`) with commas, double quotes, and embedded newlines inside quoted `Problem` values.
- `missing-agency.csv`: `Agency` column removed to verify missing-column error reporting.
- `bom-lf.csv`: Sample file encoded with a leading UTF-8 BOM and LF (`\n`) line endings.
- `header-only.csv`: Header row only (zero data rows).
- `empty.csv`: Zero-byte file to verify empty-file error handling.
- `unreadable-and-z.csv`: First 10 rows have `"not a date"` as `Created Date`, and rows 10–14 use ISO timestamps ending in `Z`.

## Running all tests

```sh
node tests/fixtures.test.mjs
node tests/csv.test.mjs
node tests/unresolved.test.mjs
node tests/review.test.mjs
```
