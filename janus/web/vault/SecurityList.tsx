import { memo, useMemo } from "react";
import { ShieldCheck } from "lucide-react";
import type { EntrySummary, SecurityReport } from "../../shared/protocol.ts";
import { compareText } from "../util.ts";
import { EntryList } from "./EntryList.tsx";

interface SecurityListProps {
  /** null until it has been loaded */
  report: SecurityReport | null;
  entries: EntrySummary[];
  selectedId: string | null;
  paths: Map<string, string>;
  onOpen: (id: string) => void;
}

/** Entries whose passwords are easily guessed or used more than once, by what is wrong with them. */
export const SecurityList = memo(function SecurityList({ report, entries, ...list }: SecurityListProps) {
  const found = useMemo(() => {
    const byId = new Map(entries.map((e) => [e.id, e]));
    const pick = (ids: string[]) =>
      ids.flatMap((id) => byId.get(id) ?? []).sort((a, b) => compareText(a.title, b.title));
    const items = report?.entries ?? [];
    const reused = new Map<number, string[]>();
    for (const { id, reuse } of items) if (reuse !== null) reused.set(reuse, [...(reused.get(reuse) ?? []), id]);
    return {
      critical: pick(items.filter((e) => e.strength === "critical").map((e) => e.id)),
      weak: pick(items.filter((e) => e.strength === "weak").map((e) => e.id)),
      reused: [...reused.values()].map(pick).filter((group) => group.length > 0),
    };
  }, [report, entries]);

  if (!report) return <p className="p-6 text-center text-sm text-gray-400">Checking your passwords…</p>;
  const reusedCount = found.reused.reduce((n, group) => n + group.length, 0);
  if (found.critical.length + found.weak.length + reusedCount === 0) {
    return (
      <div className="p-6 text-center text-sm text-gray-400">
        <ShieldCheck className="mx-auto mb-2 w-8 h-8 text-green-600" />
        {report.checked === 0 ? "No passwords to check yet." : "None of your passwords is weak or reused."}
      </div>
    );
  }
  const shown = { ...list, emptyText: "", inBin: false };
  return (
    <>
      <dl className="grid grid-cols-3 gap-2 p-3 border-b border-gray-100 text-center">
        <Count name="Critical" n={found.critical.length} color="text-red-700" />
        <Count name="Weak" n={found.weak.length} color="text-amber-700" />
        <Count name="Reused" n={reusedCount} color="text-amber-700" />
      </dl>
      {found.critical.length > 0 && (
        <Section title="Critical" hint="Guessed almost at once: change these first">
          <EntryList {...shown} entries={found.critical} />
        </Section>
      )}
      {found.weak.length > 0 && (
        <Section title="Weak" hint="Guessed with some effort">
          <EntryList {...shown} entries={found.weak} />
        </Section>
      )}
      {found.reused.length > 0 && (
        <Section title="Reused" hint="Whoever learns one opens the others">
          {found.reused.map((group) => (
            <div key={group[0]!.id} className="mb-2 border-l-4 border-amber-300">
              <p className="px-4 py-1 text-xs text-gray-500">{group.length} entries with the same password</p>
              <EntryList {...shown} entries={group} />
            </div>
          ))}
        </Section>
      )}
    </>
  );
});

function Count({ name, n, color }: { name: string; n: number; color: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-gray-500">{name}</dt>
      <dd className={`text-xl font-semibold tabular-nums ${n > 0 ? color : "text-gray-300"}`}>{n}</dd>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="px-4 pt-4 text-xs font-medium uppercase tracking-wide text-gray-500">{title}</h3>
      <p className="px-4 pb-2 text-xs text-gray-400">{hint}</p>
      {children}
    </section>
  );
}
