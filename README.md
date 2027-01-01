<div align="center">

<img src="public/icons/icon-192.png" alt="Smart Budget logo" width="96" height="96">

# Smart Budget

**A private, self-hosted budget tracker with charts, a calendar, savings goals, DPS accounts and loans, protected by a PIN.**

![Node.js 22.13+](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![ZimaOS / CasaOS](https://img.shields.io/badge/ZimaOS%20%2F%20CasaOS-ready-4c8bf5)

</div>

---

## Overview

Smart Budget helps you keep track of where your money goes. You record income and expenses, see the balance for the month, look at charts of your spending, and set aside money in savings goals. All of your application data stays on your own server in an encrypted SQLite database.

The Home screen is a dashboard made of cards: your balance, income and expenses, a 12-month chart, a spending breakdown, a calendar for picking a day, and your recent activity. The same card style is used on every tab, in a dark and a light theme, and the layout adapts to phones, tablets and computers. Buttons and controls include consistent interaction feedback, keyboard focus styling and reduced-motion support.

The app is protected by a 4 to 8 digit PIN that you choose the first time you open it. It stays signed in until you log out or the session expires; there is no one-minute inactivity lock.

## Screenshots

### Computer

| Home (dark theme) | Home (light theme) |
| :---: | :---: |
| ![Home dashboard, dark theme](docs/screenshots/home-dark-v4.png) | ![Home dashboard, light theme](docs/screenshots/home-light-v4.png) |

| Charts |
| :---: |
| ![Charts](docs/screenshots/charts-dark-v4.png) |

| Savings goals | Loan |
| :---: | :---: |
| ![Savings goals](docs/screenshots/saving-dark-v4.png) | ![Loans you gave and took](docs/screenshots/loan-dark-v4.png) |

| Categories | PIN setup |
| :---: | :---: |
| ![Categories](docs/screenshots/categories-dark-v4.png) | ![PIN setup screen](docs/screenshots/setup-dark-v4.png) |

### Phone

<p align="center">
  <img src="docs/screenshots/home-mobile-v4.png" width="230" alt="Home on a phone: balance card and tiles">
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/home-mobile-calendar-v4.png" width="230" alt="Home on a phone: calendar card with the selected day">
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/home-mobile-ledger-v4.png" width="230" alt="Home on a phone: every entry is its own card">
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/home-mobile-entry-v4.png" width="230" alt="New entry pop-up in frosted glass">
</p>

> The screenshots use sample data.

## Features

- Record income and expenses with a date, category and description. Delete entries when needed.
- A Home dashboard made of cards:
  - A balance card for the selected month, with **Expense**, **Income** and **Change** buttons, and tiles for your Cash, Bank and all-time balance.
  - Income and expenses tiles that show the change compared with last month, and tiles for money owed to you and money you owe.
  - A bar chart of income and expenses for the last 12 months. Point at a month to see the amounts.
  - Two donuts that break the month's spending and income down by category. Point at a segment or a legend row to see its amount and share.
  - A calendar card for the day-by-day view. It opens on today. Pick any day to see that day's entries, and use the arrows to change month.
  - A recent activity list that you can filter by All, Income or Expense and by All, Cash or Bank, and search by text.
- The same card style on every tab, with a layout that adapts to phones, tablets and computers. In the dark theme the cards are frosted glass over a soft ember glow, every entry in the activity list is its own card, and pop-ups, text boxes and buttons use the same frosted glass. The light theme uses clean white cards.
- Charts for income against expenses over the last 12 months, and breakdowns of where your income comes from and where you spend.
- Several bank accounts, each with its own balance, plus cash. Move money between them with **Change**.
- DPS (monthly deposit) accounts with a term and a due date, collected back into cash or a bank.
- Loans you gave and loans you took, marked as paid back when settled.
- A button that hides all amounts, and Face ID / fingerprint unlock with a passkey (needs HTTPS; the PIN still works).
- Automatic encrypted backups on your server, every 4 days by default, keeping the newest 3.
- Default categories for common income and expenses, plus your own categories with a colour and an icon.
- Savings goals with a target, an icon and a colour. Add money to a goal or withdraw it, and see the progress.
- Savings transfers appear in the ledger, marked as savings transfers.
- 14 currencies: USD, EUR, GBP, JPY, CAD, AUD, INR, BDT, CNY, CHF, SEK, NZD, SGD and AED.
- Dark, light and follow-the-phone themes, and a name for your budget that you can change.
- PIN protection. The PIN is stored as a hash, can be changed in settings, and login sessions are stored persistently in encrypted SQLite storage for up to 30 days. Login and PIN-change requests share a limit of 20 attempts per 15 minutes per IP address. The app does not automatically lock while you are away.
- Backup and restore as a file, and a CSV export of all transactions.
- Installable as a web app (manifest and service worker included).
- Charts are drawn by the app itself, with no chart library and no external requests.

## How it works

```mermaid
flowchart LR
    Browser["Browser<br/>single-page interface"] -->|"PIN login (session cookie)"| Server["Express server<br/>port 3000"]
    Server --> Auth["auth, transactions, categories,<br/>savings, banks, transfers,<br/>loans, settings, backup"]
    Auth --> DB[("smart-budget.sqlite<br/>AES-256-GCM encrypted app state")]
```

## Project structure

```text
smart-budget/
├── server/
│   ├── index.js               Express server and session setup
│   ├── db.js                  Encrypted SQLite storage and migration
│   ├── middleware.js          Authentication check
│   ├── validate.js            Input checks and safe async routes
│   ├── session-store.js       Encrypted persistent SQLite sessions
│   ├── autobackup.js          Scheduled encrypted backups
│   ├── savings-ledger.js      Savings transaction consistency
│   ├── wallets.js             Wallet balance calculations
│   ├── localday.js            Local date helpers
│   ├── tests/                 Automated tests (npm test)
│   └── routes/
│       ├── auth.js            PIN setup, login, logout, change PIN
│       ├── passkey.js         Face ID / fingerprint unlock
│       ├── banks.js           Bank and DPS accounts
│       ├── transfers.js       Change: moving money between wallets
│       ├── loans.js           Loans given and taken
│       ├── transactions.js    Transactions and monthly summary
│       ├── categories.js      Categories
│       ├── savings.js         Savings goals, deposits and withdrawals
│       ├── settings.js        Currency, theme and display name
│       └── backup.js          Backup, restore and CSV export
├── public/                    Web interface
│   ├── index.html
│   ├── manifest.json          Web app manifest
│   ├── sw.js                  Service worker
│   ├── fonts.css              Local font definitions
│   ├── fonts/                 Bundled font files
│   ├── css/
│   ├── js/
│   └── icons/
├── Dockerfile
├── .dockerignore
├── package.json
├── package-lock.json
├── Smart Budget compose.yaml  Docker Compose file for ZimaOS / CasaOS
├── .gitignore
└── docs/
    └── screenshots/           Images used in this README
```

## Installation on ZimaOS or CasaOS

The app runs as a Docker image, `mrshadow00/smart-budget:latest`. You do not need to copy application source files to CasaOS; build and publish the image from the project source, then pull it on the server.

### 1. Add the app

Import `Smart Budget compose.yaml` as a custom app. The persistent data directory is `/DATA/AppData/smart-budget/data` on the CasaOS host, mounted at `/app/data` inside the container. Keep this mapping unchanged when updating.

### 2. Open it

Open the app's port in your browser and finish the first-run setup.

### Updating and first-time JSON-to-SQLite migration

On the first startup after updating, the app can automatically migrate an existing JSON database (`data/db.json`) into encrypted SQLite storage. **The migration runs inside the new container at application startup, not while Docker builds the image.** It only runs when `smart-budget.sqlite` does not already contain application state.

Before updating, make a full copy of the entire host data directory. Do not rely only on the in-app export: the folder also contains the encryption key and any automatic backup files.

1. Stop Smart Budget in CasaOS, or run `docker compose -f "Smart Budget compose.yaml" down` from the directory containing the Compose file. Do not remove `/DATA/AppData/smart-budget/data`.
2. Copy `/DATA/AppData/smart-budget/data` to a separate safe location. For example, on the CasaOS host:

   ```bash
   cp -a /DATA/AppData/smart-budget/data \
     "/DATA/AppData/smart-budget/data-before-update-$(date +%Y%m%d-%H%M%S)"
   ```

3. Build the image from the folder containing this Dockerfile, `package.json`, and `package-lock.json`:

   ```bash
   docker build -t mrshadow00/smart-budget:latest .
   ```

4. Publish the image to your registry (for Docker Hub):

   ```bash
   docker login
   docker push mrshadow00/smart-budget:latest
   ```

5. On CasaOS, pull the new image and recreate the container:

   ```bash
   docker compose -f "Smart Budget compose.yaml" pull
   docker compose -f "Smart Budget compose.yaml" up -d
   ```

6. Watch the startup logs for the successful JSON migration message, then open the app and verify the PIN, wallets, transactions, savings/contribution history, DPS accounts, banks, transfers, loans, categories and settings. Create and test a fresh backup.

The app prepares an encrypted migration archive before writing the migrated state. It removes the old `db.json` only after SQLite has successfully committed the new state. If migration fails, startup stops and the original JSON is preserved. Keep the separate pre-update folder backup until you have verified the new installation and a restore. Never delete `encryption.key`; the database and encrypted automatic backups cannot be decrypted without the matching key.

For later updates after the migration, repeat the stop → full data-folder copy → build/push → pull/recreate steps. Since the SQLite database already exists, the JSON migration is not repeated.

## Configuration

| Variable | Default in compose | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port inside the container. The compose file publishes it on host port `8090`. |
| `DATA_DIR` | `/app/data` | Folder where the encrypted SQLite database and key are stored. |
| `DATA_ENCRYPTION_KEY` | generated key file | Optional 64-character hex key. If supplied, keep it secret and back it up separately. |
| `TZ` | `Asia/Dhaka` | Container time zone. Change it if your server uses another time zone. |
| `SESSION_SECRET` | not set | Optional. Key used to sign login-session cookies. If not set, a persistent random secret is kept in encrypted application state. |

`SESSION_SECRET` is not in the compose file. To use it, add it to the `environment` section.

Currency, theme and the budget name are changed inside the app, under **Settings**.

## Usage

1. Open the app and create your PIN.
2. On the Home screen, use the **Expense**, **Income** or **Change** buttons on the balance card to add an entry.
3. Move between months with the arrows at the top of the Home screen. Tap the month name to switch between one month and all time.
4. Pick a day in the calendar card to see what you logged on that day.
5. Open **Charts** for trends. Use the calendar card on Home for the day-by-day view of the month.
6. Open **Categories** to add your own categories.
7. Open **Saving** to create a goal, then use **Add** and **Withdraw** to move money in and out.
8. Open **Loan** to record money you lent or borrowed.
9. In **Settings**, change the currency or PIN, manage bank and DPS accounts, set up Face ID, and schedule, download or restore backups. The theme and hide-amounts buttons are at the top.

## Data and backups

The database is stored at `/DATA/AppData/smart-budget/data/smart-budget.sqlite`. On first startup after upgrading, an existing `db.json` is imported automatically; an encrypted migration archive is created, and the original JSON is removed only after SQLite has committed successfully. Application state and session records are encrypted with AES-256-GCM before being written to SQLite; the SQLite table/schema metadata itself is not encrypted. The encryption key is stored separately in `encryption.key` in the same data directory (or supplied through `DATA_ENCRYPTION_KEY`). For stronger protection against theft of the whole data volume, provide `DATA_ENCRYPTION_KEY` from a secret manager/environment outside the data directory. Keep the key safe; losing it makes the database and encrypted automatic backups unreadable. Scheduled backups are encrypted with the same AES-256-GCM key. **Download backup (.json)** creates a portable plaintext export; keep that downloaded file private. Encrypted automatic backups can only be restored by an installation with the matching key. Use **Restore from backup** to restore either supported backup format; it asks first, and refuses files with damaged entries. Backups include all application-data collections, including DPS, banks, transfers, savings, loans, categories, transactions, and settings. Authentication secrets and passkeys are intentionally not exported. **Download transactions (.csv)** exports your transactions for use in a spreadsheet.

## Security notes

- Use a PIN that you do not use anywhere else. A PIN is easier to guess than a password, so keep the app on a trusted network.
- The login is rate limited, but the app is designed for home use. If you expose it outside your home network, put it behind HTTPS, for example with a reverse proxy.
- The backup file contains all of your financial data. Store it somewhere safe.

## Development

```bash
npm ci
npm test
```

## Run without Docker

You need Node.js 22.13 or newer.

```bash
npm install --omit=dev
PORT=3000 node server/index.js
```

Open `http://localhost:3000`. Data is stored in a `data` folder inside the project unless you set `DATA_DIR`.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| "Too many attempts" at login | Wait 15 minutes and try again. |
| I forgot my PIN | The app has no PIN reset. Keep your PIN somewhere safe, and keep regular backups. |
| The port is already in use | Another app uses `8090`. Change the first number in the `ports` entry. |
| Amounts show the wrong currency | Change the currency under **Settings**. |

## Bank / Cash, Change and Loan

- **Bank and Cash balances** are shown on the balance card, under the all-time balance. Tap **Bank** to see each account. Bank + Cash = all-time balance. Entries from before the Bank/Cash option existed count as bank.
- **Change** (the Change button on the balance card): move money between cash and a bank, or between two banks. It is not income or expense.
- **DPS**: add one under **Settings → Bank accounts** (type DPS), pay into it with **Change**, and use **Collect** to close it. Money paid into a DPS counts as an expense.
- **Savings**: every deposit and withdrawal picks Bank or Cash.
- **Loan** tab: record a loan you gave (they owe you) or took (you owe them), each with Bank/Cash. When it is settled you choose which wallet the money goes into / comes out of.
- **No negative money**: bank, cash and the all-time balance can never go below zero. Anything that would do that (spending, moving, saving, lending, repaying, or deleting an entry whose money was already spent) is refused with a message. This includes deleting a savings or DPS deposit whose money was already taken back out. "This period" can still be negative.
- Changes, loans, DPS accounts and all other application-data collections are included in the JSON backup.
