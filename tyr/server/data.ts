// Your data: a user's whole drawer as one JSON file, to keep or read (see packages/data-exchange).
// Tyr is written by hand and only ever added to, so nothing is imported back: the file is a copy,
// not a way in. It holds what the page loads, in the same shape (Dossier in shared/protocol.ts):
// every file, place, entry, every revision of every answer, the care notes, words given, concerns,
// corrections, what was said about me, and the incidents with their history and hearsay.
import { dataFile } from "@axis2/data-exchange/server";
import type { Store } from "./dossier.ts";

export function createDataExchange(store: Pick<Store, "load">) {
  return {
    exportData: (owner: string) => dataFile("tyr", store.load(owner)),
  };
}
