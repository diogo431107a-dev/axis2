import { useState, type FormEvent } from "react";
import { COINS, CURRENCY_INFO, FIAT, type Coin, type Fiat } from "../../shared/currencies.ts";
import type { Settings } from "../../shared/protocol.ts";
import { api, describeError } from "../api.ts";
import { useSettings } from "../settings.ts";
import { Dialog } from "../ui/Dialog.tsx";

/** How the user's money is shown: the main currency, and the main coin. */
export function SettingsDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const settings = useSettings();
  const [currency, setCurrency] = useState<Fiat>(settings.currency);
  const [coin, setCoin] = useState<Coin>(settings.coin);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await api("/api/settings", { method: "PUT", body: { currency, coin } satisfies Settings });
      onSaved();
    } catch (err) {
      setError(describeError(err));
      setSaving(false);
    }
  }

  return (
    <Dialog title="Settings" onClose={onClose}>
      <form onSubmit={(e) => void save(e)} noValidate>
        <label className="field">
          <span>Main currency</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value as Fiat)}>
            {FIAT.map((c) => (
              <option key={c} value={c}>
                {CURRENCY_INFO[c].name} ({c})
              </option>
            ))}
          </select>
          <small>Every total and report is in it, and new accounts start in it. Each account keeps its own.</small>
        </label>
        <label className="field">
          <span>Main crypto</span>
          <select value={coin} onChange={(e) => setCoin(e.target.value as Coin)}>
            {COINS.map((c) => (
              <option key={c} value={c}>
                {CURRENCY_INFO[c].name} ({c})
              </option>
            ))}
          </select>
          <small>The Crypto page adds up in it, and new crypto accounts start with it.</small>
        </label>
        <p className="dollars muted">You can switch whenever you like: your entries don't change.</p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
