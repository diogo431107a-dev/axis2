// Switches the admins set in the panel, kept in the database so they survive restarts and take
// effect on the next request.
import type { DatabaseSync } from "node:sqlite";

export class Settings {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private get(key: string): string | undefined {
    const r = this.db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string } | undefined;
    return r?.value;
  }

  private set(key: string, value: string): void {
    this.db
      .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }

  /** Whether visitors may create their own account. Closed unless an admin opened it. */
  registrationOpen(): boolean {
    return this.get("registration") === "open";
  }

  setRegistrationOpen(open: boolean): void {
    this.set("registration", open ? "open" : "closed");
  }
}
