import { isCoin } from "../../shared/currencies.ts";
import type { Currency } from "../../shared/protocol.ts";
import { money, parseAmount } from "../format.ts";
import { moneyName, useSettings } from "../settings.ts";
import { convert, type TypedValue } from "./typed.ts";

interface ValueProps {
  currency: Currency | undefined;
  /** What was typed, in the currency's smallest unit; null while it can't be read. */
  amount: number | null;
  typed: TypedValue;
  /** What it was saved as worth, in the main currency, if the amount and the date are as they were. */
  saved?: number | null | undefined;
  /** For what you already held: it's what it cost, which isn't always what it's worth. */
  asCost?: boolean;
}

/**
 * Under an amount of a coin: what it's worth, and a way to type it instead. Reais and dollars say
 * nothing, unless there's no rate for the day and the user has to type what the amount was worth.
 */
export function Value({ currency, amount, typed, saved, asCost }: ValueProps) {
  const { currency: main } = useSettings();
  if (currency === undefined || currency === "USD") return null;
  const coin = isCoin(currency);

  if (coin && typed.loading) return <p className="dollars muted">Finding the price…</p>;

  if (typed.typing) {
    return (
      <div className="dollars">
        <label className="field">
          <span>
            {asCost ? "What it cost you" : "What it was worth"}, in {moneyName(typed.unit)}
          </span>
          <input
            inputMode="decimal"
            autoComplete="off"
            value={typed.text}
            onChange={(e) => typed.setText(e.target.value)}
            placeholder="0.00"
          />
        </label>
        <button type="button" className="link" onClick={() => typed.setTyping(false)}>
          Work it out for me
        </button>
      </div>
    );
  }
  if (!coin) return null;

  const typeInstead = (
    <button type="button" className="link" onClick={() => typed.setTyping(true)}>
      {asCost ? "Type what it cost you instead" : "Type what it was worth instead"}
    </button>
  );
  if (saved !== undefined && saved !== null) {
    return (
      <p className="dollars">
        Saved as worth <strong>{money(Math.abs(saved), main)}</strong>. {typeInstead}
      </p>
    );
  }
  if (!typed.rates?.[currency]) return <p className="dollars">No price is available for that day. {typeInstead}</p>;
  const worth = amount === null ? null : convert(Math.abs(amount), currency, main, typed.rates);
  return (
    <p className="dollars">
      {worth !== null && worth !== 0 && (
        <>
          About <strong>{money(worth, main)}</strong>
          {asCost ? ", which counts as what it cost you" : ""}.{" "}
        </>
      )}
      {typeInstead}
    </p>
  );
}

/** For a coin, what Fafnir read from what was typed, in full: a slip here costs real money. */
export function ReadAs({ text, currency }: { text: string; currency: Currency | undefined }) {
  if (!isCoin(currency) || text.trim() === "") return null;
  const amount = parseAmount(text, currency);
  return <small>{amount === null ? "That doesn't read as an amount." : `Read as ${money(amount, currency)}.`}</small>;
}
