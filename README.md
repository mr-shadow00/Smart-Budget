<div align="center">

<img src="public/icons/icon-192.png" alt="Smart Budget logo" width="96" height="96">

# Smart Budget

**A private, self-hosted budget tracker with charts, a calendar and savings goals, protected by a PIN.**

![Node.js 20](https://img.shields.io/badge/Node.js-20-339933?logo=nodedotjs&logoColor=white)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![ZimaOS / CasaOS](https://img.shields.io/badge/ZimaOS%20%2F%20CasaOS-ready-4c8bf5)

</div>

---

## Overview

Smart Budget helps you keep track of where your money goes. You record income and expenses, see the balance for the month, look at charts of your spending, and set aside money in savings goals. All of your data stays on your own server, in a single file.

The Home screen is a dashboard made of cards: your balance, income and expenses, a 12-month chart, a spending breakdown, a calendar for picking a day, and your recent activity. The same card style is used on every tab, in a dark and a light theme, and the layout adapts to phones, tablets and computers.

The app is protected by a 4 to 8 digit PIN that you choose the first time you open it.

## Screenshots

### Computer

| Home (dark theme) | Home (light theme) |
| :---: | :---: |
| ![Home dashboard, dark theme](docs/screenshots/home-dark-v4.png) | ![Home dashboard, light theme](docs/screenshots/home-light-v4.png) |

| Charts | Calendar |
| :---: | :---: |
| ![Charts](docs/screenshots/charts-dark-v4.png) | ![Calendar of daily spending](docs/screenshots/calendar-dark-v4.png) |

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

> The screenshots show invented sample data created for this documentation.

## Features

- Record income and expenses with a date, category and description. Edit or delete them later.
- A Home dashboard made of cards:
  - A balance card for the selected month, with **Expense**, **Income** and **Change** buttons, and tiles for your Cash, Bank and all-time balance.
  - Income and expenses tiles that show the change compared with last month, and tiles for money owed to you and money you owe.
  - A dot-style chart of income and expenses for the last 12 months. Point at a month to see the amounts.
  - A spending donut that breaks the month down by category. Point at a segment or a legend row to see its amount and share.
  - A calendar card. It opens on today. Pick any day to see that day's entries, and use the arrows to change month.
  - A recent activity list that you can filter by All, Income or Expense and by All, Cash or Bank, and search by text.
- The same card style on every tab, with a layout that adapts to phones, tablets and computers. In the dark theme the cards are frosted glass over a soft ember glow, every entry in the activity list is its own card, and pop-ups, text boxes and buttons use the same frosted glass. The light theme uses clean white cards.
- Charts for income against expenses over the last 12 months, and breakdowns of where your income comes from and where you spend.
- A Calendar tab that shows the income and spending for every day of the month, and the entries for the day you pick.
- Default categories for common income and expenses, plus your own categories with a colour and an icon.
- Savings goals with a target, an icon and a colour. Add money to a goal or withdraw it, and see the progress.
- Savings transfers appear in the ledger, marked as savings transfers.
- 14 currencies: USD, EUR, GBP, JPY, CAD, AUD, INR, BDT, CNY, CHF, SEK, NZD, SGD and AED.
- Dark and light themes, and a name for your budget that you can change.
- PIN protection. The PIN is stored as a hash, can be changed in the settings, and sessions last 30 days. After repeated failed attempts, further logins are blocked for 15 minutes.
- Backup and restore as a file, and a CSV export of all transactions.
- Installable as a web app (manifest and service worker included).
- Charts are drawn by the app itself, with no chart library and no external requests.

## How it works

```mermaid
flowchart LR
    Browser["Browser<br/>single-page interface"] -->|"PIN login (session cookie)"| Server["Express server<br/>port 3000"]
    Server --> Auth["auth, transactions,<br/>categories, savings,<br/>settings, backup"]
    Auth --> DB[("data/db.json<br/>transactions, categories,<br/>savings, settings, PIN hash")]
```

## Project structure

```text
smart-budget/
├── server/
│   ├── index.js               Express server and session setup
│   ├── db.js                  JSON storage and default categories
│   ├── middleware.js          Authentication check
│   └── routes/
│       ├── auth.js            PIN setup, login, logout, change PIN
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
├── package.json
├── package-lock.json
├── Smart Budget compose.yaml  Docker Compose file for ZimaOS / CasaOS
├── dashboard icon.txt         Link to an icon you can use on your dashboard
├── .dockerignore
├── .gitignore
└── docs/
    └── screenshots/           Images used in this README
```

## Installation on ZimaOS or CasaOS

### 1. Copy the files to your server

Create the folder `/DATA/AppData/smart-budget/app` on your server and copy these items into it. The `docs` folder and the compose file do not need to be copied.

```text
/DATA/AppData/smart-budget/
├── app/
│   ├── server/              <- copy the whole folder
│   ├── public/              <- copy the whole folder
│   ├── package.json         <- copy
│   ├── package-lock.json    <- copy
│   └── node_modules/        <- created automatically on first start
└── data/                    <- created automatically
    └── db.json                  all of your budget data
```

### 2. Add the app

1. Open the **Custom Install** option in your ZimaOS or CasaOS dashboard.
2. Choose **Import** and paste the contents of `Smart Budget compose.yaml`.
3. Replace `your-time-zone` in the `TZ` line with your own time zone, for example `Asia/Dhaka`.
4. Click **Install**.

The first start downloads the dependencies, so it needs an internet connection and can take a minute or two. After that, open `http://<server-ip>:8090`.

> **Port note:** the compose file publishes Smart Budget on host port `8090`, the same port used by the Secret Generator compose file. If you run both apps, change the first number in one of the `ports` entries.

### 3. Choose your PIN

The first time you open the app, it asks you to create a PIN of 4 to 8 digits. You will use it to log in from then on.

## Configuration

| Variable | Default in compose | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port inside the container. The compose file publishes it on host port `8090`. |
| `DATA_DIR` | `/app/data` | Folder where `db.json` is stored. |
| `TZ` | `your-time-zone` | Container time zone. Replace the placeholder with your own. |
| `SESSION_SECRET` | not set | Optional. Key used to sign login sessions. If not set, the app generates one and keeps it in the data file. |

`SESSION_SECRET` is not in the compose file. To use it, add it to the `environment` section.

Currency, theme and the budget name are changed inside the app, under **Settings**.

## Usage

1. Open the app and create your PIN.
2. On the Home screen, use the **Expense**, **Income** or **Change** buttons on the balance card to add an entry.
3. Move between months with the arrows at the top of the Home screen. Tap the month name to switch between one month and all time.
4. Pick a day in the calendar card to see what you logged on that day.
5. Open **Charts** for trends and **Calendar** for a day-by-day view of the whole month.
6. Open **Categories** to add your own categories.
7. Open **Saving** to create a goal, then use **Add** and **Withdraw** to move money in and out.
8. Open **Loan** to record money you lent or borrowed.
9. In **Settings**, change the currency, theme or PIN, and download or restore a backup.

## Data and backups

All data is stored in `/DATA/AppData/smart-budget/data/db.json`. Copy that file to back it up. You can also use **Download backup (.json)** in the settings, and restore it later with **Restore from backup**. **Download transactions (.csv)** exports your transactions for use in a spreadsheet.

## Security notes

- Use a PIN that you do not use anywhere else. A PIN is easier to guess than a password, so keep the app on a trusted network.
- The login is rate limited, but the app is designed for home use. If you expose it outside your home network, put it behind HTTPS, for example with a reverse proxy.
- The backup file contains all of your financial data. Store it somewhere safe.

## Run without Docker

You need Node.js 20 or newer.

```bash
npm install --omit=dev
PORT=3000 node server/index.js
```

Open `http://localhost:3000`. Data is stored in a `data` folder inside the project unless you set `DATA_DIR`.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| The page does not load right after installing | The first start is downloading dependencies. Wait a minute and refresh. |
| "Too many attempts" at login | Wait 15 minutes and try again. |
| I forgot my PIN | The app has no PIN reset. Keep your PIN somewhere safe, and keep regular backups. |
| The port is already in use | Another app uses `8090`. Change the first number in the `ports` entry. |
| Amounts show the wrong currency | Change the currency under **Settings**. |

## Bank / Cash, Change and Loan

- **Bank and Cash balances** are shown in the Cash, Bank and All-time tiles on the balance card. Bank + Cash = all-time balance. Entries from before the Bank/Cash option existed count as bank.
- **Change** (the Change button on the balance card): move money between bank and cash. It is not income or expense.
- **Savings**: every deposit and withdrawal picks Bank or Cash.
- **Loan** tab: record a loan you gave (they owe you) or took (you owe them), each with Bank/Cash. When it is settled you choose which wallet the money goes into / comes out of.
- **No negative money**: bank, cash and the all-time balance can never go below zero. Anything that would do that (spending, moving, saving, lending, repaying, or deleting an entry whose money was already spent) is refused with a message. "Balance this period" can still be negative.
- Changes and loans are included in the JSON backup.
