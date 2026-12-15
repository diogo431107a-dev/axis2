// One-off work as the server starts, before anything is served.
import type { DatabaseSync } from "node:sqlite";
import { watchDeletedUsers } from "@axis2/heimdall2-client/server";
import { forgetOwners, lastDeletedSeq } from "./db.ts";

/**
 * A run of the memory model the server was stopped in the middle of changed nothing (it worked on
 * a scratch copy); clear the copy away and say so on the run.
 */
export function closeCutShortRuns(db: DatabaseSync): void {
  const leftover = db.prepare("SELECT id FROM memory_runs WHERE ok IS NULL").all() as { id: number }[];
  for (const table of ["memory_files", "memory_versions"]) {
    db.prepare(`DELETE FROM ${table} WHERE space LIKE 'scratch:%' OR space LIKE 'rebuild:%'`).run();
  }
  db.prepare(
    "UPDATE memory_runs SET ok = 0, error = 'The server stopped before this run finished; nothing was changed.', finished_at = ? WHERE ok IS NULL",
  ).run(new Date().toISOString());
  if (leftover.length > 0)
    console.log(`${leftover.length} memory run(s) cut short by the last stop; nothing was changed`);
}

/**
 * Someone deleted from Heimdall 2 leaves nothing behind: checked now and every hour. The last
 * deletion seen is saved with the data, so each one is handled once. `afterwards` runs after any
 * were deleted (to delete their files), and `forget` with every id Heimdall 2 listed (for what is
 * kept outside the database). Returns the stop.
 */
export function removeGoneUsers(
  db: DatabaseSync,
  afterwards: () => void = () => {},
  forget: (ids: readonly string[]) => void = () => {},
): () => void {
  const watch = watchDeletedUsers({
    lastSeq: () => lastDeletedSeq(db),
    onDeleted(ids, seq) {
      const gone = forgetOwners(db, ids, seq);
      for (const id of gone) console.log(`Deleted the companions and chats of ${id}, deleted from Heimdall 2`);
      if (gone.length > 0) afterwards();
      forget(ids);
    },
  });
  return () => watch.stop();
}
