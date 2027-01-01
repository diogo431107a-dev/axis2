// What a form's value needs: "type what it was worth instead" and the day's rates. Apart from Value.tsx
// so that file only exports components.
import { useEffect, useState } from "react";
import { convert as convertWith, isCoin } from "../../shared/currencies.ts";
import type { Currency, Fiat, IsoDate, Rate, RatedCurrency } from "../../shared/protocol.ts";
import { api } from "../api.ts";
import { parseAmount } from "../format.ts";
import { useSettings } from "../settings.ts";

export type DayRates = Record<RatedCurrency, Rate | null>;

/** Every currency's rate on a day. `loading` is true until the answer for this very date is in. */
export function useRates(date: IsoDate, enabled: boolean): { loading: boolean; rates: DayRates | null } {
  const [answer, setAnswer] = useState<{ date: IsoDate; rates: DayRates | null } | null>(null);
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date);

  useEffect(() => {
    if (!enabled || !validDate) return;
    let cancelled = false;
    void api<DayRates>(`/api/rates?date=${date}`)
      .then((rates) => {
        if (!cancelled) setAnswer({ date, rates });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ date, rates: null });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, validDate, date]);

  return answer?.date === date ? { loading: false, rates: answer.rates } : { loading: true, rates: null };
}

/**
 * An amount in another currency at the day's rates, for suggesting what to type; null if a rate is
 * missing.
 */
export const convert = (amount: number, from: Currency, to: Currency, rates: DayRates | null): number | null =>
  convertWith(amount, from, to, (currency) => rates?.[currency]?.value);

/**
 * Whether the user is typing what an amount was worth, and what they typed. It's typed in the main
 * currency if it can be turned into the dollars the books keep, and in dollars otherwise.
 */
export function useTypedValue(currency: Currency | undefined, date: IsoDate) {
  const { currency: main } = useSettings();
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const coin = isCoin(currency);
  const { loading, rates } = useRates(date, coin);
  const unit: Fiat = coin && main === "BRL" && rates?.BRL ? "BRL" : "USD";
  return { typing, setTyping, text, setText, unit, rates, loading: coin && loading };
}
export type TypedValue = ReturnType<typeof useTypedValue>;

/**
 * The dollars to send with a save, with the sign of `amount`. undefined means "work them out from the
 * rate"; null means what was typed can't be read.
 */
export function typedUsd(typed: TypedValue, currency: Currency | undefined, amount: number): number | undefined | null {
  if (currency === undefined || currency === "USD" || !typed.typing) return undefined;
  const value = typed.loading ? null : parseAmount(typed.text, typed.unit);
  const usd = value === null ? null : convert(Math.abs(value), typed.unit, "USD", typed.rates);
  if (usd === null) return null;
  return amount < 0 ? -usd : usd;
}
