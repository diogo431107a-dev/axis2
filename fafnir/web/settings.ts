// The user's settings, for every page and form: which currency totals are in, and the coin crypto adds up in.
import { createContext, useContext } from "react";
import type { Currency, Settings } from "../shared/protocol.ts";

export const SettingsContext = createContext<Settings>({ currency: "USD", coin: "BTC" });
export const useSettings = (): Settings => useContext(SettingsContext);

/** What everyday money is called in a sentence. */
export const moneyName = (currency: Currency): string => (currency === "BRL" ? "reais" : "US dollars");
