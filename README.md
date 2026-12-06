# Bill Calendar

A small bill tracker that answers three questions at a glance: what is due next, how much goes out in the next 30 days, and how much to set aside each month so yearly and quarterly bills never surprise you.

Free, no sign-up, no network requests. Bills are saved only in this browser (localStorage). Amounts are in Canadian dollars.

## Run it

```
npm install
npm start
```

Then open http://127.0.0.1:4179. The app is plain HTML, CSS and JavaScript modules, so any static file server works. There is no build step.

## Test it

```
npm test          unit tests (node:test)
npm run test:tz   the same unit tests under America/Toronto and Pacific/Auckland
npm run e2e       Playwright, headless Chromium, against a local server on 127.0.0.1
```

First time only: `npx playwright install chromium`.

## How it is laid out

- `src/money.js`: typed text to whole cents, and cents to display text.
- `src/schedule.js`: pure date and money math on `YYYY-MM-DD` strings in UTC. No DOM, no storage.
- `src/store.js`: versioned localStorage with safe handling of corrupt or blocked storage, plus an in-memory fake.
- `src/backup.js`, `src/csv.js`, `src/ics.js`, `src/dedupe.js`: pure text in, text out for the JSON backup, the CSV export and import, the calendar file and the "already present" rule. No DOM.
- `src/examples.js`: the made-up bills for the empty state, dated relative to today.
- `src/data-panel.js`, `src/files.js`: the "Your data" panel, the import preview and the file download helper.
- `src/app.js`: wires the page. User text is only ever set with `textContent`.

## Your data

- Download backup saves a JSON file. Restore asks whether to replace everything or add only bills you do not have yet.
- Export CSV and Import CSV use the columns Name, Amount, How often, Next due and Monthly share (ignored on import). Dates are YYYY-MM-DD or M/D/YYYY when the month is clear; 03/04/2027 is rejected as ambiguous. Nothing is saved until you confirm the preview.
- Add to my calendar downloads an .ics file. Bills on the 31st use BYMONTHDAY=-1 and the 29th and 30th use BYSETPOS=-1, so short months keep the clamp. Reminders go off at 9 in the morning.
- Nothing is uploaded. Files are made and read in the browser.

## Privacy and hosting

Bills are stored in this browser's localStorage, which belongs to the whole origin, not to one page. If the app is hosted on a shared address such as `yourname.github.io`, every page and project on that address can read the same storage, so host it on an address of its own if you want it kept apart. Bills are never sent anywhere. On the published github.io site only, a GoatCounter script counts page visits (path, referrer, screen size, no cookies); it does not read the bills, but like any script on the page it could, which is one more reason to prefer an address of its own. Local runs load no outside script. Event titles in the calendar file include amounts, so do not import that file into a shared calendar.

## Rules worth knowing

- Money is integer cents. Each bill's monthly figure is rounded, and every total is a sum of those rounded figures, so the cards always match the list.
- "Set aside each month" counts only bills that come less often than monthly (every 2 months, quarterly, every 6 months, yearly), the same rule the 12 month view uses. Weekly and every 2 weeks bills are left out of that figure, and the smaller "All bills" line shows the monthly share of everything.
- "Try with example bills" adds 8 made-up bills whose ids start with `example-`. "Remove example bills" deletes only those; every other bill is kept.
- A monthly, quarterly or yearly bill keeps its original day: 31 Jan, 28 Feb, 31 Mar. A yearly bill on 29 Feb falls on 28 Feb in non-leap years.
- A due date in the past rolls forward to the first date on or after today.
- "Next 30 days" is today through today plus 29.
