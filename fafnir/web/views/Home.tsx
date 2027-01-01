import { ChevronLeft, ChevronRight, CircleAlert } from "lucide-react";
import { isCoin } from "../../shared/currencies.ts";
import { hasOwnPage, isLoan, type Book, type Currency, type MoneyAccount } from "../../shared/protocol.ts";
import { addMonths, holdsDebt, localDate, money, showDate, showMonth, signedMoney } from "../format.ts";
import { useSettings } from "../settings.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
/** A rate this old means the sources have been failing, not just a weekend or a holiday. */
const STALE_DAYS = 5;

/** What is owed reads as that, either way round; everything else as a plain balance. */
export function BalanceText({ account }: { account: MoneyAccount }) {
  const owed = holdsDebt(account) && account.balance < 0;
  const owedToYou = account.kind === "lent" && account.balance > 0;
  return (
    <span className="amount">
      {owed && <small>you owe </small>}
      {owedToYou && <small>owed to you </small>}
      {money(owed ? -account.balance : account.balance, account.currency)}
    </span>
  );
}

/** What a coin's balance is worth, in the main currency. Reais and dollars speak for themselves. */
export function CoinValue({ account }: { account: MoneyAccount }) {
  const { currency } = useSettings();
  if (!isCoin(account.currency)) return null;
  return (
    <small className="muted">{account.valueNow === null ? "no price yet" : money(account.valueNow, currency)}</small>
  );
}

export function AccountRows({ accounts, onOpen }: { accounts: MoneyAccount[]; onOpen: (a: MoneyAccount) => void }) {
  const groups = new Map<string, MoneyAccount[]>();
  for (const a of accounts) groups.set(a.group, [...(groups.get(a.group) ?? []), a]);
  return [...groups].map(([group, rows]) => (
    <section key={group} className="account-group">
      {group && <h3>{group}</h3>}
      <ul className="rows">
        {rows.map((a) => (
          <li key={a.id}>
            <button type="button" className="row" onClick={() => onOpen(a)}>
              <span className="row-main">{a.name}</span>
              <span className="row-end">
                <BalanceText account={a} />
                <CoinValue account={a} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  ));
}

export function Home({
  book,
  month,
  onMonth,
  onAddAccount,
  onOpenAccount,
}: {
  book: Book;
  month: string;
  onMonth: (month: string) => void;
  onAddAccount: () => void;
  onOpenAccount: (account: MoneyAccount) => void;
}) {
  const accounts = book.accounts.filter((a) => !a.closed && !hasOwnPage(a.kind));
  const things = book.accounts.filter((a) => !a.closed && a.kind === "asset");
  const loans = book.accounts.filter((a) => !a.closed && isLoan(a.kind));
  const names = new Map(book.categories.map((c) => [c.id, c.name]));
  const { moneyIn, moneyOut, spending, missingRate, change } = book.month;
  const { currency } = book.settings;
  const other = currency === "USD" ? "reais" : "dollars";
  const biggest = spending[0]?.total ?? 1;
  const thisMonth = localDate().slice(0, 7);
  // Only someone with money on both sides of it needs to know the dollar's rate is old.
  const needsRate = (c: Currency) => (currency === "BRL" ? c !== "BRL" : c === "BRL");
  const rate = book.accounts.some((a) => a.balance !== 0 && needsRate(a.currency)) ? book.rates.BRL : null;
  const rateAge = rate ? (Date.parse(localDate()) - Date.parse(rate.date)) / DAY_MS : 0;

  if (book.accounts.length === 0) {
    return (
      <div className="welcome">
        <h1>Welcome to Fafnir</h1>
        <p>
          Fafnir keeps track of what you have, what you owe and where your money goes. You can write amounts in reais or
          dollars, and it shows everything added up in one of them: US dollars, unless you pick reais in Settings.
        </p>
        <p>Start with one account: your bank, your wallet or a credit card.</p>
        <button type="button" className="btn primary" onClick={onAddAccount}>
          Add your first account
        </button>
      </div>
    );
  }

  return (
    <>
      <section className="worth">
        <p className="label">What I'm worth</p>
        <p className="worth-number">{money(book.have - book.owe, currency)}</p>
        <dl className="worth-parts">
          <div>
            <dt>What I have</dt>
            <dd>{money(book.have, currency)}</dd>
          </div>
          <div>
            <dt>What I owe</dt>
            <dd>{money(book.owe, currency)}</dd>
          </div>
        </dl>
        {book.missingRate && (
          <p className="notice" role="status">
            <CircleAlert aria-hidden /> Some rates or prices aren't available yet, so those balances aren't counted in
            these totals.
          </p>
        )}
        {rate && rateAge > STALE_DAYS && (
          <p className="notice" role="status">
            <CircleAlert aria-hidden /> The latest exchange rate is from {showDate(rate.date)}. Fafnir couldn't get a
            newer one.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>{showMonth(month)}</h2>
          <div className="month-nav">
            <button
              type="button"
              className="icon-btn"
              onClick={() => onMonth(addMonths(month, -1))}
              aria-label="Previous month"
            >
              <ChevronLeft aria-hidden />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={month >= thisMonth}
              onClick={() => onMonth(addMonths(month, 1))}
              aria-label="Next month"
            >
              <ChevronRight aria-hidden />
            </button>
          </div>
        </div>
        <dl className="month-numbers">
          <div>
            <dt>Money in</dt>
            <dd className="pos">{money(moneyIn, currency)}</dd>
          </div>
          <div>
            <dt>Money out</dt>
            <dd>{money(moneyOut, currency)}</dd>
          </div>
          <div>
            <dt>Left over</dt>
            <dd>{money(moneyIn - moneyOut, currency)}</dd>
          </div>
        </dl>
        {missingRate && (
          <p className="notice" role="status">
            <CircleAlert aria-hidden /> Some of this month isn't counted, for want of an exchange rate.
          </p>
        )}
        {change && (change.start !== 0 || change.end !== 0) && (
          <>
            <h3>What you're worth, start to end</h3>
            <dl className="change">
              <div>
                <dt>At the start</dt>
                <dd>{money(change.start, currency)}</dd>
              </div>
              <div>
                <dt>Money in, less money out</dt>
                <dd>{signedMoney(moneyIn - moneyOut, currency)}</dd>
              </div>
              {change.added !== 0 && (
                <div>
                  <dt>Starting balances and balance checks</dt>
                  <dd>{signedMoney(change.added, currency)}</dd>
                </div>
              )}
              {change.revalued !== 0 && (
                <div>
                  <dt>
                    Value changes
                    <small>New values you gave things you own.</small>
                  </dt>
                  <dd>{signedMoney(change.revalued, currency)}</dd>
                </div>
              )}
              {change.rates !== 0 && (
                <div>
                  <dt>
                    Price and exchange rate changes
                    <small>Your {other} and coins worth more or less than before, and what exchanging cost.</small>
                  </dt>
                  <dd>{signedMoney(change.rates, currency)}</dd>
                </div>
              )}
              <div className="change-end">
                <dt>{month === thisMonth ? "Now" : "At the end"}</dt>
                <dd>{money(change.end, currency)}</dd>
              </div>
            </dl>
          </>
        )}
        {spending.length > 0 && (
          <>
            <h3>Where it went</h3>
            <ul className="bars">
              {spending.map((s) => (
                <li key={s.category}>
                  <span>{names.get(s.category)}</span>
                  <span className="bar" aria-hidden>
                    <span style={{ width: `${Math.max(2, (s.total / biggest) * 100)}%` }} />
                  </span>
                  <span className="amount">{money(s.total, currency)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Accounts</h2>
        </div>
        <AccountRows accounts={accounts} onOpen={onOpenAccount} />
      </section>

      {things.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Things I own</h2>
          </div>
          <AccountRows accounts={things} onOpen={onOpenAccount} />
        </section>
      )}

      {loans.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Loans</h2>
          </div>
          <AccountRows accounts={loans} onOpen={onOpenAccount} />
        </section>
      )}
    </>
  );
}
