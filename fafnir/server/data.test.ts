import { beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { DataFileError } from "@axis2/data-exchange/server";
import type { Currency, Entry, Rate } from "../shared/protocol.ts";
import { createDataExchange } from "./data.ts";
import { openDatabase } from "./db.ts";
import { createLedger, type Ledger } from "./ledger.ts";

const ME = "odin";
const DAY = "2026-10-05";
const RATE: Rate = { currency: "BRL", value: 5, date: "2026-10-01", source: "test" };

interface File {
  accounts: {
    id?: string;
    name: string;
    kind: string;
    currency: string;
    group?: string;
    closed?: boolean;
    balance?: number;
  }[];
  categories: { id?: string; name: string; kind: string }[];
  entries: (Partial<Entry> & Record<string, unknown>)[];
  budgets: { category: string; from: string; period?: string; currency: string; amount: number | null }[];
  [key: string]: unknown;
}

let db: DatabaseSync;
let ledger: Ledger;
let data: ReturnType<typeof createDataExchange>;
let n = 0;
const id = () => `id-00000-${++n}`;

const exported = () => JSON.parse(JSON.stringify(data.exportData(ME))) as File;
const preview = (file: unknown) => data.importData(ME, file, true).summary;
const apply = (file: unknown) => data.importData(ME, file, false).summary;
const category = (name: string) => ledger.load(ME, "2026-10").categories.find((c) => c.name === name)!.id;
const balance = (accountId: string) => ledger.load(ME, "2026-10").accounts.find((a) => a.id === accountId)!.balance;

function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof DataFileError) return err.message;
    throw err;
  }
  throw new Error("expected a DataFileError");
}

let bank: string;
let card: string;
let lunch: string;

beforeEach(() => {
  db = openDatabase(":memory:");
  ledger = createLedger(db, (currency: Currency) => (currency === "BRL" ? RATE : null));
  data = createDataExchange(db, ledger);
  bank = id();
  card = id();
  ledger.addAccount(ME, { id: bank, name: "Itaú", kind: "bank", currency: "BRL", starting: 100_000, date: DAY });
  ledger.addAccount(ME, { id: card, name: "Nubank", kind: "card", currency: "BRL" });
  lunch = ledger.addEntry(ME, {
    id: id(),
    kind: "spent",
    date: DAY,
    account: bank,
    other: category("Food"),
    amount: 5_000,
  }).id;
  ledger.setBudget(ME, category("Food"), { month: "2026-10", period: "month", currency: "BRL", amount: 80_000 });
});

describe("your data", () => {
  it("exports the books, and the same file back changes nothing", () => {
    const file = exported();
    expect(file).toMatchObject({ format: "fafnir", version: 2 });
    expect(file.accounts.map((a) => [a.name, a.balance])).toEqual([
      ["Itaú", 95_000],
      ["Nubank", 0],
    ]);
    expect(file.categories.some((c) => c.name === "Food" && c.kind === "expense")).toBe(true);
    expect(file.entries.map((e) => e.kind)).toEqual(["starting", "spent"]);
    expect(file.budgets).toEqual([
      { category: category("Food"), from: "2026-10", period: "month", currency: "BRL", amount: 80_000 },
    ]);
    const summary = apply(file);
    for (const counts of Object.values(summary)) expect(counts.added + counts.changed + counts.deleted).toBe(0);
  });

  it("rewrites a changed entry by the forms' rules, and keeps the version before", () => {
    const file = exported();
    const spent = file.entries.find((e) => e.id === lunch)!;
    spent.amount = 10_000;
    delete spent.usd; // worked out again from the day's rate
    spent.memo = "Lunch";
    expect(preview(file).entries).toMatchObject({ changed: 1, unchanged: 1 });
    expect(ledger.allEntries(ME).find((e) => e.id === lunch)!.amount).toBe(5_000);
    apply(file);
    const after = ledger.allEntries(ME).find((e) => e.id === lunch)!;
    expect(after).toMatchObject({ amount: 10_000, usd: 2_000, memo: "Lunch", rate: { value: 5 } });
    expect(balance(bank)).toBe(90_000);
    expect((exported().history as { action: string }[]).map((h) => h.action)).toEqual(["changed"]);

    // Other dollars are typed ones.
    const again = exported();
    again.entries.find((e) => e.id === lunch)!.usd = 2_500;
    apply(again);
    expect(ledger.allEntries(ME).find((e) => e.id === lunch)).toMatchObject({ usd: 2_500, rate: null });
  });

  it("adds entries and accounts without ids, named by name, and deletes what the file leaves out", () => {
    const file = exported();
    file.accounts.push({ name: "Wallet", kind: "cash", currency: "BRL" });
    file.categories.push({ name: "Books", kind: "expense" });
    file.entries = file.entries.filter((e) => e.id !== lunch);
    file.entries.push({ kind: "moved", date: DAY, account: "itaú", other: "Wallet", amount: 20_000 });
    file.entries.push({ kind: "spent", date: DAY, account: "Wallet", other: "Books", amount: 3_000, memo: "Dune" });
    file.accounts = file.accounts.filter((a) => a.name !== "Nubank");
    expect(apply(file)).toMatchObject({
      accounts: { added: 1, deleted: 1, unchanged: 1 },
      categories: { added: 1 },
      entries: { added: 2, deleted: 1, unchanged: 1 },
    });
    const wallet = ledger.load(ME, "2026-10").accounts.find((a) => a.name === "Wallet")!;
    expect(wallet.balance).toBe(17_000);
    expect(balance(bank)).toBe(80_000);
    expect(ledger.load(ME, "2026-10").accounts.some((a) => a.name === "Nubank")).toBe(false);
  });

  it("keeps a sold thing closed, its entries in place", () => {
    const car = id();
    ledger.addAccount(ME, { id: car, name: "Car", kind: "asset", currency: "BRL", starting: 50_000, date: DAY });
    ledger.sell(ME, car, { id: id(), valueId: id(), account: bank, amount: 40_000, date: DAY });
    const file = exported();
    file.entries.find((e) => e.kind === "revalued")!.memo = "FIPE";
    expect(apply(file).entries).toMatchObject({ changed: 1 });
    expect(exported().accounts.find((a) => a.name === "Car")).toMatchObject({ closed: true, balance: 0 });
  });

  it("changes budgets, matched by category and month", () => {
    const file = exported();
    file.budgets[0]!.amount = 90_000;
    file.categories.push({ name: "Travel", kind: "expense" });
    file.budgets.push({ category: "Travel", from: "2026-01", period: "year", currency: "USD", amount: 100_000 });
    expect(apply(file).budgets).toEqual({ added: 1, changed: 1, deleted: 0, unchanged: 0 });
    expect(exported().budgets.map((b) => [b.from, b.amount])).toEqual([
      ["2026-01", 100_000],
      ["2026-10", 90_000],
    ]);
  });

  it("refuses a bad file, saying where, and changes nothing", () => {
    const before = JSON.stringify(exported().entries);
    const wrongSide = exported();
    wrongSide.entries.push({ kind: "spent", date: DAY, account: "Itaú", other: "Salary", amount: 1 });
    expect(refusal(() => apply(wrongSide))).toBe(
      "entries[2].other: must be the id or name of a spending category in the file",
    );

    const stillUsed = exported();
    stillUsed.categories = stillUsed.categories.filter((c) => c.name !== "Food");
    stillUsed.budgets = [];
    expect(refusal(() => apply(stillUsed))).toMatch(/^entries\[1\]\.other: /);

    const leftOut = exported();
    leftOut.accounts = leftOut.accounts.filter((a) => a.name !== "Itaú");
    leftOut.entries = leftOut.entries.filter((e) => e.kind !== "spent");
    expect(refusal(() => apply(leftOut))).toMatch(/^entries\[0\]\.account: /);

    const unbalanced = exported();
    unbalanced.entries.find((e) => e.id === lunch)!.amount = -5;
    expect(refusal(() => apply(unbalanced))).toBe("entries[1]: The amount must be above zero");

    const otherUser = exported();
    ledger.addAccount("thor", { id: "id-of-thor", name: "Thor's", kind: "bank", currency: "USD" });
    otherUser.accounts.push({ id: "id-of-thor", name: "Mine now", kind: "bank", currency: "USD" });
    expect(refusal(() => apply(otherUser))).toMatch(/belongs to someone else/);

    expect(refusal(() => apply({ format: "fafnir", version: 1, accounts: [] }))).toMatch(/old/i);
    expect(JSON.stringify(exported().entries)).toBe(before);
  });

  it("refuses an account that has to stay what it is", () => {
    const file = exported();
    file.accounts[0]!.currency = "USD";
    expect(refusal(() => apply(file))).toBe("accounts[0].currency: an account's currency can't change");
  });
});
