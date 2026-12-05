# Money Counter

Count Singapore dollar notes and coins in your browser and keep a dated history of each count, for
as many people as you like.

- Type how many of each note and coin you have. The line totals, the note and coin subtotals and the
  grand total update as you type.
- Save a count under a label (for example "Till close"). Each user has their own saved counts, which
  they can edit or delete later.
- Export a user's saved counts to a CSV file for Excel or Google Sheets.

Denominations: $1000, $100, $50, $10, $5 and $2 notes; $1, 50c, 20c and 10c coins.

Users are simple profiles with no passwords. The app runs on your own computer only: nothing is sent
anywhere, and other devices on your network can't open it.

## What you need

- [Node.js](https://nodejs.org/) 20 or newer (the LTS version is fine). To check, run `node -v` in a
  terminal.
- [Git](https://git-scm.com/), if you want to download with `git clone`. You can also download a ZIP
  instead.

## Download and install

With Git:

```sh
git clone https://github.com/Arkblaze29/Money_counter.git
cd Money_counter
npm install
```

Without Git: on the [GitHub page](https://github.com/Arkblaze29/Money_counter), choose **Code →
Download ZIP**, unzip it, open a terminal in the unzipped folder and run `npm install`.

## Start it

```sh
npm start
```

Then open <http://localhost:3000> in your browser. Leave the terminal open while you use the app;
press `Ctrl+C` in it to stop.

## How to use it

1. Choose **New user** and enter a name. Pick who is counting from the **Counting as** list.
2. Type a number next to each note and coin. Press `Enter` to jump to the next box.
3. Optionally give the count a label, then choose **Save count**. Without a label it is named after
   the date and time.
4. Your saved counts appear under **Saved counts**, newest first. Choose **Edit** to change one (then
   **Update count**) or **Delete** to remove it.
5. Choose **Export CSV** to download the selected user's saved counts.

**Delete user** removes that user and all of their saved counts. Both kinds of delete ask first and
can't be undone.

## Your data

Everything is saved in one file, `data/db.json`, inside the project folder. To back it up, copy that
file while the app is stopped; to move to another computer, copy it into the same place there. The
`data` folder is not part of the download, so updating the app never overwrites it.

To use a different port or data file, set `PORT` and `DB_FILE` before starting. In PowerShell:

```powershell
$env:PORT = "3123"; $env:DB_FILE = "C:\path\to\my-counts.json"; npm start
```

In macOS or Linux shells:

```sh
PORT=3123 DB_FILE=/path/to/my-counts.json npm start
```

## For developers

The server is Node.js with Express (`server.js`, `src/`); the page is plain HTML, CSS and JavaScript
in `public/`, with no build step. Amounts are stored as whole cents.

| Command            | What it does                                      |
| ------------------ | ------------------------------------------------- |
| `npm run dev`      | Start the app and restart it when a file changes  |
| `npm test`         | Unit and API tests                                |
| `npm run test:e2e` | Browser tests with Playwright (uses its own data) |
| `npm run lint`     | ESLint and a Prettier format check                |
| `npm run format`   | Format all files with Prettier                    |

The browser tests need Playwright's Chromium once: `npx playwright install chromium`.
