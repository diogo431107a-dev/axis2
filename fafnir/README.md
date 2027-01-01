# Fafnir Personal Finances

What you have, what you owe and where your money goes, with crypto, loans, the things you own and budgets, added up in US dollars or reais. Fafnir (FPF for short) is double-entry bookkeeping for people who have never heard of it: you say you spent, received or moved money, and the books are kept for you. It has no login of its own: it uses the sessions of [Heimdall](../heimdall/README.md), and whoever is signed in there sees their own money and nobody else's. It is in the **Tier 1** plan: Heimdall lets in only users on Tier 1 or above.

| Layer    | Technology                                                                        |
| -------- | --------------------------------------------------------------------------------- |
| Frontend | React 19, Vite 8                                                                  |
| Backend  | Express 5, SQLite through Node's built-in `node:sqlite`                           |
| Database | `/var/lib/axis2-fafnir/fafnir.db` on a server, `data/fafnir.db` in development    |
| Sign-in  | Heimdall, through `@axis2/heimdall-client`                                        |
| Address  | `https://fafnir.<domain>`; https://localhost:9456 in WSL; port 5189 in `pnpm dev` |

```
shared/
  protocol.ts        API types and limits: the wire format, used by the server and the page
  currencies.ts      every currency, its decimals, and the arithmetic that depends on them
server/
  index.ts           routes, /healthz, deleted users' books, the spreadsheet, graceful shutdown
  db.ts              SQLite schema and migrations (PRAGMA user_version)
  ledger.ts          entries into postings that add up to zero; balances and monthly totals
  data.ts            Your data: the books as one JSON file, and such a file imported back
  rates.ts           the rate and prices of each day: fetching, keeping and looking them up
  holdings.ts        what each coin cost, replayed from the entries
web/
  App.tsx            signing in, the sidebar, and which page and dialog are open
  api.ts             fetch for the API
  format.ts          reading and showing amounts and dates
  settings.ts        the main currency and coin, for every page and form
  forms/             the dialogs: an entry, an account, a loan and its payments, something you own, its value
                     and its sale, a budget, Check balance, Settings, and the line for what an amount was worth
  views/             the pages: Home, Worth, Spending, Activity, Accounts, Loans, Things I own, Crypto, Categories
  ui/                the dialog and the About box
deploy/
  fafnir.service     systemd unit (sandboxed)
  fafnir.caddy       Caddy site: /api to the service, everything else from dist/web
```

## How it works

**Words.** The page says what a person would say. Underneath, it is ordinary double entry:

| On the page                             | In the books                                |
| --------------------------------------- | ------------------------------------------- |
| What I have, What I owe, What I'm worth | Assets, liabilities, net worth              |
| Spent, Received                         | An expense or income posting                |
| Moved (also: paying a card's bill)      | A transfer between two accounts             |
| Exchanged                               | A transfer through a hidden trading account |
| Categories                              | Expense and income accounts                 |
| The balance when an account was added   | Opening balance, against hidden equity      |
| Check balance                           | Reconciliation, with an adjusting entry     |

**The rule of the books.** Every transaction is made of postings that add up to zero, in each currency and in dollars. `assertBalanced` checks that before anything is written, whatever made the transaction. Amounts are whole cents, never floating point.

**Main currency.** Settings has the currency of every total and report, US dollars at first or reais, and the main coin, Bitcoin at first. They only change what is shown: the books are the same either way. Each account, entry, loan and thing shows its own currency and nothing else; a coin also shows what it's worth in the main currency. In reais, whatever was in reais counts as it is, whatever was traded for reais or priced in them counts at what was really paid, and the rest goes from its fixed dollars at its day's rate. If that rate isn't known, it's left out and the page says so. The settings aren't in the Your data file.

**US dollars.** The books themselves are always kept in US dollars. An account keeps its own currency, so R$ 100 spent from a Brazilian account takes R$ 100 from it. The entry's value in dollars is worked out from that day's rate when it is saved, and then stays, so past months' reports don't change. It is only worked out again if the entry's date or amount changes, or the user types what it was worth, which the forms only ask for a coin or for want of a rate. What an account is worth now, for What I have and What I owe, uses the latest rate.

**Exchange rates.** The server fetches USD/BRL from Banco Central's PTAX (the selling rate, published around midday on business days), or the same figures through Frankfurter if the bank is down, every hour and whenever a form needs a day it doesn't have. A day with no rate, like a weekend, uses the last one before it. Saving never depends on a source being up: without a known rate the form asks what it was worth. The pages show no rates. The browser never talks to the sources (the site's CSP wouldn't let it), and the server asks for the same pair whatever anyone holds, so they learn nothing about anyone's money. The rates are public figures, kept once for all users.

**Exchanging.** Exchanged takes one currency out of an account and puts another into a second one. Each currency goes through a hidden "Currency exchange" account, so each adds up to zero and no rate is needed for the books to balance: the two amounts say what happened. The form suggests what arrived from the day's rate, and asks if the two amounts are more than 10% away from it. The US dollar side is the entry's value.

**Prices in another currency.** A purchase or income can be in the other currency than its account: $20 charged as R$ 115 to a card in reais. The form suggests what was charged from the day's rate, for typing over from the statement. The account moves by what it was charged, the entry's value is the US dollar side, and the price is kept with it.

**Why what you're worth changed.** For each month Home gives what the user was worth at its start and its end, each at that day's rates and prices, with what lies between: money in less money out, starting balances and balance checks, and Price and exchange rate changes. That last one is what's left, so the sum always holds: coins and the other currency worth more or less than before, and what exchanging cost beyond the reference rate. A month that needs a rate nobody knows shows none of it.

**Crypto.** Fafnir only keeps records. It never connects to a wallet or an exchange, never trades, and never stores seed phrases, private keys, API keys or a wallet's extended public key. A coin's amounts are in its smallest unit (8 decimals for BTC and ICP, 6 for USDC), and typing one, a lone `.` or `,` is always the decimal point, with the form saying what it read. "Set up Coinbase and Sparrow" makes Coinbase BTC, ICP and USDC, and Sparrow BTC. Sparrow only holds Bitcoin. Staked ICP is simply another account, and a staking reward is a Received entry.

**What a coin's worth.** Prices are the daily close from Coinbase, or from Kraken if Coinbase is down, every 15 minutes, in US dollars. USDC counts as exactly $1 unless Kraken's price is more than 1% away, and then the market's figure counts, with a notice. A trade takes its dollars from the first of USD, USDC, BRL, BTC, ICP it involves, so 20 ICP for 50 USDC is $50, and where a coin is all there is to go by, the user can type what it was worth instead.

**What a coin cost.** The Crypto page adds every coin up in the main coin, with its worth in the main currency below, and keeps an average cost per coin in the main currency, across all the user's accounts, so moving a coin between them doesn't change it. It's worked out from the entries each time and never stored. A reward costs its value on the day, and money already held costs what the user says, or the day's price. Selling or spending at more than the average is what "From coins sold" adds up; a balance check going down lowers the quantity without counting as a sale. If more goes out than ever came in, the rest counts as having cost nothing, and the page says so. These figures are for the user's own view, not a tax calculation.

**Fees.** Moved and Exchanged can have a fee, as part of what left. It's recorded as spending under Fees and isn't part of what a coin cost: its value is its share of the trade, so it needs no second rate. A move sends the amount and delivers it less the fee, which is how a network fee is recorded.

**Loans.** A loan is an account in USD or BRL: money borrowed sits below zero, money lent above it, so What I owe and What I have count them with no special rule. Taking one out is a move between it and one of the user's accounts, which is why it doesn't change what they're worth; a fee taken out of it does, as spending under Fees. An older loan is added with only what's left, as a starting balance. A payment is a total and how much of it was interest, always in the loan's own currency: interest goes to Interest paid or to Interest, and the rest comes off the loan. Add interest makes a balance grow with no money moving, so it can match a lender's statement. Check balance covers a loan that's forgiven or wrong. Fafnir doesn't work interest out or keep a schedule: the user types what happened. Paying more than what's left isn't refused, since entries are often typed out of order; the loan shows as overpaid. What was borrowed, what's come off and the interest so far are read from the entries each time, never stored.

**Things I own.** Something the user owns that isn't money but could be sold, like a car or a house, is an account in USD or BRL holding its value. Fafnir never looks a value up: the user types it, from a car's FIPE price or a valuation, and gives a new one whenever they like. Buying one is a move from the account or loan that paid, so it doesn't change what they're worth, and taxes or fees on top are ordinary spending. One already owned is added at its value today, as a starting balance. A new value is recorded as the difference, against a hidden "Value changes" account, so it shows on the month's walk as its own line, Value changes, and isn't spending or income; it can be deleted, not changed. Selling does three things in one transaction: the value becomes the price, the money moves to an account, and it closes. Savings need nothing of their own: a savings account is a kind of account, and its interest is a Received entry.

**Worth.** What the user is worth at the end of every month since their first entry, each at that day's rates, drawn as a line over columns of its parts: money (cash, bank, savings), crypto, things they own, what they're owed, and debts below zero. Any balance below zero counts as a debt. A month whose rates aren't known is left blank rather than guessed. The same figures are there as a table. Below it, where it is now: today's worth by those parts and by currency, as shares of what they have, with debts set apart. The chart's five colours are a fixed order checked for colour blindness against the panel.

**Spending and budgets.** A budget is a limit for a spending category, each month or for the whole calendar year, in reais or dollars, as the user thinks of it. Fafnir doesn't hold the goals behind it, only the limit. A category has one or the other, never both. A monthly budget applies from the month it's set until it's changed, so past months keep the budget they had, and removing one also applies from its month on. A yearly budget is for spending that comes in lumps, like IPVA, insurance or travel: it covers its whole year from January, so it replaces any monthly budget set within that year, holds into the next years until it's changed, and each month shows the year so far against it. A monthly budget or a removal later in the year takes over from its month. Unused budget doesn't carry over. Spending in the budget's currency counts as typed; anything else goes by the same rule as the main currency, so R$ 1,500 for food stays R$ 1,500 whatever the dollar does. Going over is shown, never blocked. The Spending page also has each category's spending and the month's money in and out for the last 12 months, in the main currency.

**Accounts.** Cash, bank account, savings or credit card, each in USD or BRL, or a crypto account holding one coin (BTC, ICP or USDC). Any of them can be in a group, which is how Coinbase's balances stay together. A card's balance is normally below zero: what is owed. An account with nothing in it can be closed, and one with no entries deleted.

**Check balance.** The user types what the bank shows; if it differs from what is recorded on that day, the difference is added as a balance check. It can be deleted, not changed.

**Changing the past.** Entries can be changed and deleted. The version before each change is kept in the `history` table, and it is in the Your data file, for reading.

**Your data** (in the sidebar) downloads the books as one JSON file, `{ "format": "fafnir", "version": 2, "exportedAt", "accounts", "categories", "entries", "budgets", "history" }` (see [`@axis2/data-exchange`](../packages/data-exchange/README.md)), and imports such a file back in their place, after showing what it would add, change and delete. The file is the truth: an account, category or entry with one of your ids is overwritten, one without an id is added, and what the file leaves out is deleted; budgets are matched by category and month. An entry names its account and category by id or by name, so a new account can be used in the same file. Entries are saved again by their forms' rules, so every one still adds up to zero: an entry's dollars stay as they are unless its date or amount changes, or the file gives other `usd` (then they count as typed); a new entry's dollars come from its day's rate, fetched first if needed, unless the file gives them. Each change and delete is kept in the history, like one made on the page. An account's balance, an entry's currency and rate, and the history are for reading; the hidden accounts never appear. An account can't change its currency, a loan or something you own stays one, and an account left out goes only if no entry uses it. The same dialog downloads every entry as a spreadsheet (CSV), which can't be imported.

**Saving.** Each entry is saved on the server before its dialog closes: it says "saved" by closing, or says why not and keeps what was typed. An entry's id is made by the browser, so sending it twice saves it once. Dates can't be in the future, as entries are things that happened.

**Signing out.** If the session ends, a notice asks to sign in again in a new tab, and an open form keeps what was typed. If a different user signs in (in another tab), the page starts over as that user: every request names the user the page belongs to, and the API refuses it (409) if someone else is signed in.

## Not yet

The six phases of the plan are done. Savings goals and recurring entries were left out on purpose: Fafnir records what happened and what you have.

Later: bank, Coinbase and Sparrow file imports, card installments, and loan schedules.

## Installing and data

```bash
sudo bash deploy/install.sh fafnir localhost           # WSL: https://localhost:9456
sudo bash deploy/install.sh fafnir gansoazul.com.br    # https://fafnir.gansoazul.com.br
```

With a real domain, `fafnir.<domain>` needs a DNS record first, unless a wildcard covers it.

The database is `/var/lib/axis2-fafnir/fafnir.db`, readable only by the service. It is not encrypted beyond that, like the other modules (Janus excepted). Back it up regularly, with the service stopped:

```bash
sudo systemctl stop axis2-fafnir
sudo install -m 600 -o "$USER" /var/lib/axis2-fafnir/fafnir.db ~/fafnir-backup-$(date +%Y%m%d).db
sudo systemctl start axis2-fafnir
```

Books belong to a Heimdall user **id**, so a user can change their username or email and keep them. When a user is deleted in Heimdall, Fafnir deletes their books within the hour (it asks Heimdall at start-up and then every hour). **Your data…** in the sidebar downloads your own copy, as a spreadsheet or as a file that can be imported back.
