# Bill Calendar

A small bill tracker that answers three questions at a glance: what is due next, how much goes out in the next 30 days, and how much to save each month for big bills so yearly and quarterly bills never surprise you.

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
- `src/paydays.js`, `src/pay-view.js`: the pay period math (pure) and the list of pay periods.
- `src/examples.js`: the made-up bills for the empty state, dated relative to today.
- `src/data-panel.js`, `src/files.js`: the "Your data" panel, the import preview and the file download helper.
- `src/app.js`: wires the page. User text is only ever set with `textContent`.

## Your data

- Download backup saves a JSON file. Restore asks whether to replace everything or add only bills you do not have yet.
- Export CSV and Import CSV use the columns Name, Amount, How often (Weekly, Every 2 weeks, Monthly, Every 2 months, Quarterly, Every 6 months, Yearly or One time; once, one-time and one off also work), Next due, Monthly share (ignored on import) and Amount varies (optional; yes, y, true or 1 in any case means the amount changes each time, anything else or a missing column means it does not). Dates are YYYY-MM-DD or M/D/YYYY when the month is clear; 03/04/2027 is rejected as ambiguous. Nothing is saved until you confirm the preview.
- Add to my calendar downloads an .ics file. Bills on the 31st use BYMONTHDAY=-1 and the 29th and 30th use BYSETPOS=-1, so short months keep the clamp. Reminders go off at 9 in the morning. A one time expense is a single event on its date, with no repeat rule.
- Nothing is uploaded. Files are made and read in the browser.

## Newer features

- Paid: the first coming up date of each bill has a Paid button (also in the calendar day detail). It stores an optional `paidThrough` date on the bill and leaves `nextDue` alone, so a bill on the 31st keeps its 31st. Undo restores the previous value; only the latest payment can be undone.
- Amount changes each time: an optional `amountVaries: true` on a bill. Amounts show as "about $X" and totals that include one say so.
- Pay periods: the pay schedule is saved in the preferences (`bill-calendar:prefs:v1`) as `payday: { cadence, nextPayday }`. A period runs from a payday to the day before the next one. Twice a month means the 15th and the last day of each month; an entered date that is neither is a payday itself, and the 15th or last day after it follow.
- One time expenses: the cadence value `once` ("One time" in the form). Its only occurrence is its `nextDue` date, and a past date is kept instead of rolled forward. It counts in Coming up, the totals, Next due, the calendar and pay periods, but not in "Save each month for big bills", "All bills ... a month" or "Who's eating my money?". Past ones are listed under "Past one time expenses" at the end of Your bills.
- Past months: the calendar goes back 12 months. Repeating bills there are drawn by stepping back from the saved date with the same month rules, and marked Scheduled (read only, not a record of what was paid). One time expenses in the past are real records and can be edited or deleted from the day detail.
- Buffer: one time expenses dated in the last 3 full calendar months are averaged per month (whole cents, rounded half up) and shown under "Save each month for big bills" when above zero.
- Bills saved before these features have none of the new fields and behave as before. The saved data version stays 1.

## Privacy and hosting

Bills are stored in this browser's localStorage, which belongs to the whole origin, not to one page. If the app is hosted on a shared address such as `yourname.github.io`, every page and project on that address can read the same storage, so host it on an address of its own if you want it kept apart. Bills are never sent anywhere. On the published github.io site only, a GoatCounter script counts page visits (path, referrer, screen size, no cookies); it does not read the bills, but like any script on the page it could, which is one more reason to prefer an address of its own. Local runs load no outside script. Event titles in the calendar file include amounts, so do not import that file into a shared calendar.

## Rules worth knowing

- Money is integer cents. Each bill's monthly figure is rounded, and every total is a sum of those rounded figures, so the cards always match the list.
- "Save each month for big bills" counts only bills that come less often than monthly (every 2 months, quarterly, every 6 months, yearly), the same rule the 12 month view uses. Weekly and every 2 weeks bills are left out of that figure, and the smaller "All bills" line shows the monthly share of everything.
- "Try with example bills" adds 8 made-up bills whose ids start with `example-`. "Remove example bills" deletes only those; every other bill is kept.
- A monthly, quarterly or yearly bill keeps its original day: 31 Jan, 28 Feb, 31 Mar. A yearly bill on 29 Feb falls on 28 Feb in non-leap years.
- A due date in the past rolls forward to the first date on or after today, except for a one time expense, which stays where it is.
- "Next 30 days" is today through today plus 29.
