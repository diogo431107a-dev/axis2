// Your data: a user's books as one JSON file, and such a file imported back in their place (see
// packages/data-exchange). The file is the truth: accounts, categories and entries with one of the
// user's ids are overwritten, those without an id are added, and those the file leaves out are
// deleted; budgets are matched by category and month. An entry names its accounts by id or by name,
// so a new account can be used in the same file. Entries are written by the same rules as the forms,
// so every one still adds up to zero: dollars stay as saved unless the date or the amount changes,
// or the file gives other dollars. The hidden accounts never appear, and the history is for reading.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  NO_CHANGES,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readBoolean,
  readChoice,
  readDataFile,
  readId,
  readList,
  readObject,
  type Counts,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { isCoin } from "../shared/currencies.ts";
import {
  BUDGET_PERIODS,
  CATEGORY_KINDS,
  CURRENCIES,
  ENTRY_KINDS,
  LIMITS,
  LOAN_ENTRY_KINDS,
  MONEY_KINDS,
  hasOwnPage,
  type BudgetPeriod,
  type CategoryKind,
  type Currency,
  type Entry,
  type MoneyKind,
} from "../shared/protocol.ts";
import { StoreError, transaction } from "./errors.ts";
import { checkAmount, checkName, checkText, isMonth, type FileEntry, type Ledger } from "./ledger.ts";

const ID = /^[A-Za-z0-9-]{8,64}$/;
const isId = (id: string) => ID.test(id);
const FILE_ENTRY_KINDS = [...ENTRY_KINDS, ...LOAN_ENTRY_KINDS, "starting", "adjustment", "revalued"] as const;

interface AccountRow {
  id: string;
  name: string;
  kind: string;
  currency: string | null;
  grp: string;
  closed: number;
  created_at: string;
}

interface BudgetRow {
  category: string;
  from_month: string;
  period: BudgetPeriod;
  currency: Currency;
  amount: number | null;
}

interface InAccount extends Incoming {
  key: string;
  name: string;
  kind: MoneyKind;
  currency: Currency;
  group: string;
  closed: boolean;
}

interface InCategory extends Incoming {
  key: string;
  name: string;
  kind: CategoryKind;
}

interface InEntry extends Incoming {
  key: string;
  raw: Record<string, unknown>;
  kind: Entry["kind"];
}

interface InBudget {
  where: string;
  category: string;
  from: string;
  period: BudgetPeriod;
  currency: Currency;
  amount: number | null;
}

/** Runs a ledger check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError) {
      if (err.code === "no-rate") {
        throw new DataFileError(where, "no rate or price is known for that day; give its usd");
      }
      throw new DataFileError(where, err.message);
    }
    throw err;
  }
}

/** An amount part of an entry: a number, or `{ amount }` as an export writes it. */
function amountOf(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "object" && "amount" in value) return (value as { amount: unknown }).amount;
  return value;
}

/** The kind of account or category an entry's `other` has to be, by the entry's kind. */
function otherPool(kind: Entry["kind"]): "expense" | "income" | "money" | null {
  if (kind === "spent") return "expense";
  if (kind === "received") return "income";
  if (kind === "moved" || kind === "exchanged" || kind === "repaid" || kind === "collected") return "money";
  return null;
}

const sameForeign = (a: { currency: string; amount: number } | null, b: { currency: string; amount: number } | null) =>
  a === null || b === null ? a === b : a.currency === b.currency && a.amount === b.amount;

export function createDataExchange(db: DatabaseSync, ledger: Ledger) {
  const selectAccounts = db.prepare(
    "SELECT id, name, kind, currency, grp, closed, created_at FROM accounts WHERE owner = ? ORDER BY created_at, id",
  );
  const selectBalances = db.prepare(`
    SELECT p.account_id AS id, SUM(p.amount) AS balance FROM postings p JOIN accounts a ON a.id = p.account_id
    WHERE a.owner = ? GROUP BY p.account_id`);
  const selectBudgets = db.prepare(
    "SELECT category, from_month, period, currency, amount FROM budgets WHERE owner = ? ORDER BY from_month, category",
  );
  const selectHistory = db.prepare("SELECT tx_id, action, at, snapshot FROM history WHERE owner = ? ORDER BY seq");
  const accountOwner = db.prepare("SELECT owner, kind FROM accounts WHERE id = ?");
  const entryOwner = db.prepare("SELECT owner FROM transactions WHERE id = ?");
  const insertAccount = db.prepare(`
    INSERT INTO accounts (id, owner, name, kind, currency, grp, closed, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`);
  const updateAccount = db.prepare(
    "UPDATE accounts SET name = ?, kind = ?, grp = ?, updated_at = ? WHERE id = ? AND owner = ?",
  );
  const openAccount = db.prepare("UPDATE accounts SET closed = 0 WHERE id = ? AND owner = ?");
  const setClosed = db.prepare("UPDATE accounts SET closed = ? WHERE id = ? AND owner = ?");
  const hasPostings = db.prepare("SELECT 1 FROM postings WHERE account_id = ? LIMIT 1");
  const deleteAccount = db.prepare("DELETE FROM accounts WHERE id = ? AND owner = ?");
  const deleteBudgets = db.prepare("DELETE FROM budgets WHERE owner = ?");
  const insertBudget = db.prepare(`
    INSERT INTO budgets (owner, category, from_month, period, currency, amount, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const countEntries = db.prepare("SELECT COUNT(*) AS n FROM transactions WHERE owner = ?");
  const countAccounts = db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE owner = ?");

  const isMoney = (kind: string) => (MONEY_KINDS as readonly string[]).includes(kind);
  const isCategory = (kind: string) => (CATEGORY_KINDS as readonly string[]).includes(kind);

  /** Checks the file's accounts, categories and budgets; entries are checked as they are written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "fafnir");
    const moneyNames = new Map<string, InAccount>();
    const accounts: InAccount[] = readList(body.accounts, "accounts", { max: LIMITS.accountsPerUser }).map((v, i) => {
      const where = `accounts[${i}]`;
      const o = readObject(v, where);
      const id = readId(o.id, `${where}.id`, isId);
      const name = at(`${where}.name`, () => checkName(o.name));
      const kind = readChoice(o.kind, `${where}.kind`, MONEY_KINDS);
      const currency = readChoice(o.currency, `${where}.currency`, CURRENCIES);
      if ((kind === "crypto") !== isCoin(currency)) {
        throw new DataFileError(where, "a crypto account holds a coin, and only a crypto account can");
      }
      const key = name.toLowerCase();
      if (moneyNames.has(key)) throw new DataFileError(`${where}.name`, `there is already an account called “${name}”`);
      const account: InAccount = {
        id,
        where,
        key: id ?? randomUUID(),
        name,
        kind,
        currency,
        group: at(`${where}.group`, () => checkText(o.group, "The group", LIMITS.group)),
        closed: readBoolean(o.closed, `${where}.closed`, false),
      };
      moneyNames.set(key, account);
      return account;
    });
    const categoryNames = new Map<string, InCategory>();
    const categories: InCategory[] = readList(body.categories, "categories", { max: LIMITS.accountsPerUser }).map(
      (v, i) => {
        const where = `categories[${i}]`;
        const o = readObject(v, where);
        const id = readId(o.id, `${where}.id`, isId);
        const name = at(`${where}.name`, () => checkName(o.name));
        const kind = readChoice(o.kind, `${where}.kind`, CATEGORY_KINDS);
        const key = `${kind}:${name.toLowerCase()}`;
        if (categoryNames.has(key)) {
          throw new DataFileError(
            `${where}.name`,
            `there is already ${kind === "expense" ? "a spending" : "an income"} category called “${name}”`,
          );
        }
        const category: InCategory = { id, where, key: id ?? randomUUID(), name, kind };
        categoryNames.set(key, category);
        return category;
      },
    );
    const byId = new Map<string, InAccount | InCategory>([...accounts, ...categories].map((a) => [a.key, a]));

    /** An account or category an entry or budget names, by id or by name. */
    function find(ref: unknown, where: string, pool: "money" | "expense" | "income"): string {
      const what = pool === "money" ? "an account" : pool === "expense" ? "a spending category" : "an income category";
      if (typeof ref !== "string" || !ref.trim()) throw new DataFileError(where, `must name ${what} in the file`);
      const text = ref.trim();
      const found =
        byId.get(text) ??
        (pool === "money" ? moneyNames.get(text.toLowerCase()) : categoryNames.get(`${pool}:${text.toLowerCase()}`));
      const fits = found && (pool === "money" ? isMoney(found.kind) : found.kind === pool);
      if (!fits) throw new DataFileError(where, `must be the id or name of ${what} in the file`);
      return found.key;
    }

    const entries: InEntry[] = readList(body.entries, "entries", { max: LIMITS.entriesPerUser }).map((v, i) => {
      const where = `entries[${i}]`;
      const o = readObject(v, where);
      const id = readId(o.id, `${where}.id`, isId);
      const kind = readChoice(o.kind, `${where}.kind`, FILE_ENTRY_KINDS);
      const pool = otherPool(kind);
      const raw = {
        ...o,
        account: find(o.account, `${where}.account`, "money"),
        other: pool === null ? null : find(o.other, `${where}.other`, pool),
      };
      if (o.usd !== undefined && o.usd !== null && (typeof o.usd !== "number" || !Number.isSafeInteger(o.usd))) {
        throw new DataFileError(`${where}.usd`, "must be a whole number of US cents");
      }
      return { id, where, key: id ?? randomUUID(), raw, kind };
    });

    const budgetKeys = new Set<string>();
    const budgets: InBudget[] = readList(body.budgets, "budgets", { optional: true }).map((v, i) => {
      const where = `budgets[${i}]`;
      const o = readObject(v, where);
      const category = find(o.category, `${where}.category`, "expense");
      if (typeof o.from !== "string" || !isMonth(o.from))
        throw new DataFileError(`${where}.from`, "must be a month, YYYY-MM");
      const period = readChoice(o.period, `${where}.period`, BUDGET_PERIODS, "month");
      const currency = readChoice(o.currency, `${where}.currency`, ["USD", "BRL"] as const);
      const amount =
        o.amount === null || o.amount === undefined
          ? null
          : at(`${where}.amount`, () => checkAmount(o.amount, "The budget", currency));
      if (amount !== null && period === "year" && !o.from.endsWith("-01")) {
        throw new DataFileError(`${where}.from`, "a yearly budget starts in January");
      }
      const key = `${category}|${o.from}`;
      if (budgetKeys.has(key)) throw new DataFileError(where, "that category already has a budget from that month");
      budgetKeys.add(key);
      // Taking a budget away holds from its month on, whatever the period.
      return { where, category, from: o.from, period: amount === null ? "month" : period, currency, amount };
    });
    return { accounts, categories, entries, budgets };
  }

  /** An entry as the file gives it, its accounts found, for the ledger to write. */
  function fileEntry(e: InEntry): FileEntry {
    const o = e.raw;
    return {
      kind: e.kind,
      date: o.date,
      memo: o.memo,
      account: o.account as string,
      other: o.other as string | null,
      amount: o.amount,
      usd: typeof o.usd === "number" ? o.usd : undefined,
      paid: o.paid,
      arrived: amountOf(o.arrived),
      fee: amountOf(o.fee),
      interest: amountOf(o.interest),
    };
  }

  /** Whether an entry in the file says what is saved. Dollars left out mean "as they are". */
  function sameEntry(saved: Entry, e: InEntry): boolean {
    const f = fileEntry(e);
    const paid = f.paid === null || f.paid === undefined ? null : (f.paid as { currency: string; amount: number });
    return (
      saved.kind === f.kind &&
      saved.date === f.date &&
      saved.memo === (typeof f.memo === "string" ? f.memo.trim() : f.memo === undefined ? "" : f.memo) &&
      saved.account === f.account &&
      saved.other === f.other &&
      saved.amount === f.amount &&
      (f.usd === undefined || saved.usd === f.usd) &&
      sameForeign(saved.paid, paid) &&
      (saved.arrived?.amount ?? undefined) === f.arrived &&
      (saved.fee?.amount ?? undefined) === (f.fee === 0 ? undefined : f.fee) &&
      (saved.interest?.amount ?? undefined) === (f.interest === 0 ? undefined : f.interest)
    );
  }

  return {
    exportData(owner: string) {
      // The ledger makes a new user's books, with their hidden accounts and first categories.
      ledger.importer(owner);
      const rows = selectAccounts.all(owner) as unknown as AccountRow[];
      const balances = new Map(
        (selectBalances.all(owner) as { id: string; balance: number }[]).map((b) => [b.id, b.balance]),
      );
      const history = selectHistory.all(owner) as { tx_id: string; action: string; at: string; snapshot: string }[];
      return dataFile("fafnir", {
        accounts: rows
          .filter((a) => isMoney(a.kind))
          .map((a) => ({
            id: a.id,
            name: a.name,
            kind: a.kind,
            currency: a.currency,
            group: a.grp,
            closed: a.closed === 1,
            balance: balances.get(a.id) ?? 0,
          })),
        categories: rows.filter((a) => isCategory(a.kind)).map((a) => ({ id: a.id, name: a.name, kind: a.kind })),
        entries: ledger.allEntries(owner),
        budgets: (selectBudgets.all(owner) as unknown as BudgetRow[]).map((b) => ({
          category: b.category,
          from: b.from_month,
          period: b.period,
          currency: b.currency,
          amount: b.amount,
        })),
        history: history.map((h) => ({
          entry: h.tx_id,
          action: h.action,
          at: h.at,
          before: JSON.parse(h.snapshot) as unknown,
        })),
      });
    },

    /** Makes the owner's books what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      const book = ledger.importer(owner);
      return previewOrApply(
        (fn) => transaction(db, fn),
        preview,
        () => {
          const rows = selectAccounts.all(owner) as unknown as AccountRow[];
          const usedElsewhere = (id: string) => {
            const row = accountOwner.get(id) as { owner: string; kind: string } | undefined;
            return row !== undefined && (row.owner !== owner || !(isMoney(row.kind) || isCategory(row.kind)));
          };
          const accounts = mirror<AccountRow, InAccount>({
            existing: new Map(rows.filter((a) => isMoney(a.kind)).map((a) => [a.id, a])),
            incoming: file.accounts,
            same: (row, a) =>
              row.name === a.name &&
              row.kind === a.kind &&
              row.currency === a.currency &&
              row.grp === a.group &&
              (row.closed === 1) === a.closed,
            usedElsewhere,
          });
          const categories = mirror<AccountRow, InCategory>({
            existing: new Map(rows.filter((a) => isCategory(a.kind)).map((a) => [a.id, a])),
            incoming: file.categories,
            same: (row, c) => row.name === c.name && row.kind === c.kind,
            usedElsewhere,
          });
          // An id that is an account's can't be a category's, or the other way round.
          for (const { item, saved } of [...accounts.change, ...categories.change]) {
            if (isMoney(saved.kind) !== isMoney(item.kind)) {
              throw new DataFileError(item.where, "an account stays an account, and a category a category");
            }
          }
          const savedEntries = new Map(ledger.allEntries(owner).map((e) => [e.id, e]));
          const entries = mirror<Entry, InEntry>({
            existing: savedEntries,
            incoming: file.entries,
            same: sameEntry,
            usedElsewhere: (id) => {
              const row = entryOwner.get(id) as { owner: string } | undefined;
              return row !== undefined && row.owner !== owner;
            },
          });
          const savedBudgets = selectBudgets.all(owner) as unknown as BudgetRow[];
          const budgetsBefore = new Map(savedBudgets.map((b) => [`${b.category}|${b.from_month}`, b]));
          const budgets: Counts = { ...NO_CHANGES };
          for (const b of file.budgets) {
            const saved = budgetsBefore.get(`${b.category}|${b.from}`);
            if (!saved) budgets.added++;
            else if (saved.period === b.period && saved.currency === b.currency && saved.amount === b.amount) {
              budgets.unchanged++;
            } else budgets.changed++;
          }
          budgets.deleted = savedBudgets.length - budgets.changed - budgets.unchanged;
          const summary = {
            accounts: accounts.counts,
            categories: categories.counts,
            entries: entries.counts,
            budgets,
          };
          if (!changesAnything(summary)) return summary;

          // Accounts first, every one in the file open while entries are written, so a closed one
          // (something sold, say) can still be named.
          const now = new Date().toISOString();
          for (const { item, saved } of accounts.change) {
            if (saved.currency !== item.currency) {
              throw new DataFileError(`${item.where}.currency`, "an account's currency can't change");
            }
            if ((hasOwnPage(saved.kind) || hasOwnPage(item.kind)) && saved.kind !== item.kind) {
              throw new DataFileError(
                `${item.where}.kind`,
                saved.kind === "asset" || item.kind === "asset"
                  ? "something you own stays that, and an account stays an account"
                  : "a loan stays a loan, and which way it goes can't change",
              );
            }
            updateAccount.run(item.name, item.kind, item.group, now, item.id, owner);
          }
          for (const { item, saved } of categories.change) {
            if (saved.kind !== item.kind) {
              throw new DataFileError(`${item.where}.kind`, "spending stays spending, and income stays income");
            }
            updateAccount.run(item.name, item.kind, "", now, item.id, owner);
          }
          for (const a of accounts.add) insertAccount.run(a.key, owner, a.name, a.kind, a.currency, a.group, now, now);
          for (const c of categories.add) insertAccount.run(c.key, owner, c.name, c.kind, null, "", now, now);
          for (const a of file.accounts) openAccount.run(a.key, owner);

          // Entries: those left out go first, then the rest in the file's order.
          for (const id of entries.remove) book.removeEntry(savedEntries.get(id)!);
          const changed = new Map(entries.change.map(({ item, saved }) => [item.key, saved]));
          const added = new Set(entries.add.map((e) => e.key));
          for (const e of file.entries) {
            const before = changed.get(e.key);
            if (before === undefined && !added.has(e.key)) continue;
            at(e.where, () => book.writeEntry(e.key, fileEntry(e), before ?? null));
          }

          // Accounts the file leaves out go once no entry uses them; then each is closed as the file says.
          for (const id of [...accounts.remove, ...categories.remove]) {
            if (hasPostings.get(id)) {
              const name = rows.find((r) => r.id === id)?.name ?? id;
              throw new DataFileError(
                isMoney(rows.find((r) => r.id === id)?.kind ?? "") ? "accounts" : "categories",
                `${name} is left out, but entries still use it`,
              );
            }
            deleteAccount.run(id, owner);
          }
          const wasClosed = new Map(rows.map((r) => [r.id, r.closed === 1]));
          for (const a of file.accounts) {
            if (a.closed && !wasClosed.get(a.key) && book.balanceOf(a.key) !== 0) {
              throw new DataFileError(`${a.where}.closed`, "only an account with nothing in it can be closed");
            }
            setClosed.run(a.closed ? 1 : 0, a.key, owner);
          }

          deleteBudgets.run(owner);
          for (const b of file.budgets) {
            insertBudget.run(owner, b.category, b.from, b.period, b.currency, b.amount, now);
          }

          if ((countEntries.get(owner) as { n: number }).n > LIMITS.entriesPerUser) {
            throw new DataFileError("entries", `you can have up to ${LIMITS.entriesPerUser} entries`);
          }
          if ((countAccounts.get(owner) as { n: number }).n > LIMITS.accountsPerUser) {
            throw new DataFileError("accounts", `you can have up to ${LIMITS.accountsPerUser} accounts and categories`);
          }
          return summary;
        },
      );
    },
  };
}
