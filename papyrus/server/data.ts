// Your data: every journal with its pages, the templates and the settings as one JSON file; and
// such a file imported back in their place (see packages/data-exchange). The file is the truth:
// journals and templates with one of the user's ids are overwritten, those without an id are
// added, templates the file leaves out are deleted, and journals it leaves out go to the recycle
// bin with their pages (one there whose id is in the file comes back). A page is its journal's
// page for a date: pages are matched by date, and a journal's pages become the file's.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  DataFileError,
  changesAnything,
  dataFile,
  mirror,
  previewOrApply,
  readDataFile,
  readId,
  readList,
  readObject,
  type Counts,
  type ImportResult,
  type Incoming,
} from "@axis2/data-exchange/server";
import { addDays } from "../shared/dates.ts";
import { LIMITS, type Color, type DataFile, type DataJournal, type Mood, type Settings } from "../shared/protocol.ts";
import { tagsOf } from "../shared/tags.ts";
import { countWords, normalize } from "../shared/words.ts";
import {
  DEFAULT_SETTINGS,
  StoreError,
  color,
  date,
  journalName,
  mood,
  sameName,
  settingsValue,
  templateName,
  text,
} from "./store.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (id: string) => UUID.test(id);

interface JournalRow {
  id: string;
  name: string;
  color: Color;
  template_id: string | null;
  position: number;
  deleted_at: string | null;
}

interface PageRow {
  id: number;
  journal_id: string;
  date: string;
  text: string;
  mood: Mood | null;
  created_at: string;
  updated_at: string;
}

interface TemplateRow {
  id: string;
  name: string;
  text: string;
}

interface InTemplate extends Incoming {
  key: string;
  name: string;
  text: string;
}

interface InJournal extends Incoming {
  key: string;
  name: string;
  color: Color;
  /** a template key, or null */
  template: string | null;
  pages: { where: string; date: string; text: string; mood: Mood | null }[];
}

/** Runs a store check, saying where in the file it failed. */
function at<T>(where: string, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof StoreError) throw new DataFileError(where, err.message);
    throw err;
  }
}

const isEmpty = (pageText: string, pageMood: Mood | null) => pageText.trim() === "" && pageMood === null;

export function createDataExchange(db: DatabaseSync) {
  const selectJournals = db.prepare(
    "SELECT id, name, color, template_id, position, deleted_at FROM journals WHERE owner = ? ORDER BY position, created_at",
  );
  const selectPages = db.prepare(
    "SELECT id, journal_id, date, text, mood, created_at, updated_at FROM pages WHERE owner = ? ORDER BY journal_id, date",
  );
  const selectTemplates = db.prepare("SELECT id, name, text FROM templates WHERE owner = ? ORDER BY created_at, id");
  const journalOwner = db.prepare("SELECT owner FROM journals WHERE id = ?");
  const templateOwner = db.prepare("SELECT owner FROM templates WHERE id = ?");
  const insertTemplate = db.prepare(
    "INSERT INTO templates (id, owner, name, text, created_at, updated_at) VALUES ($id, $owner, $name, $text, $now, $now)",
  );
  const updateTemplate = db.prepare(
    "UPDATE templates SET name = $name, text = $text, updated_at = $now WHERE id = $id",
  );
  const deleteTemplate = db.prepare("DELETE FROM templates WHERE id = ?");
  const insertJournal = db.prepare(
    `INSERT INTO journals (id, owner, name, color, template_id, position, created_at, updated_at)
     VALUES ($id, $owner, $name, $color, $template, $position, $now, $now)`,
  );
  const updateJournal = db.prepare(
    `UPDATE journals SET name = $name, color = $color, template_id = $template, position = $position,
       updated_at = $now, deleted_at = NULL WHERE id = $id`,
  );
  const setPosition = db.prepare("UPDATE journals SET position = ? WHERE id = ?");
  const binJournal = db.prepare("UPDATE journals SET deleted_at = ? WHERE id = ?");
  const insertPage = db.prepare(
    `INSERT INTO pages (owner, journal_id, date, text, search, mood, words, rev, created_at, updated_at)
     VALUES ($owner, $journal, $date, $text, $search, $mood, $words, $rev, $now, $now) RETURNING id`,
  );
  const updatePage = db.prepare(
    "UPDATE pages SET text = $text, search = $search, mood = $mood, words = $words, rev = $rev, updated_at = $now WHERE id = $id",
  );
  const deletePage = db.prepare("DELETE FROM pages WHERE id = ?");
  const deleteTags = db.prepare("DELETE FROM page_tags WHERE page_id = ?");
  const insertTag = db.prepare("INSERT INTO page_tags (page_id, tag) VALUES (?, ?)");
  const nextRev = db.prepare("UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value");
  const selectSettings = db.prepare("SELECT data FROM settings WHERE owner = ?");
  const upsertSettings = db.prepare(
    "INSERT INTO settings (owner, data) VALUES (?, ?) ON CONFLICT (owner) DO UPDATE SET data = excluded.data",
  );

  function transaction<T>(fn: () => T): T {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  function settingsOf(owner: string): Settings {
    const row = selectSettings.get(owner) as { data: string } | undefined;
    return row ? { ...DEFAULT_SETTINGS, ...(JSON.parse(row.data) as Partial<Settings>) } : { ...DEFAULT_SETTINGS };
  }

  /** Checks the whole file, saying where anything is wrong, before anything is written. */
  function readFile(input: unknown) {
    const body = readDataFile(input, "papyrus");
    const templates = readList(body.templates, "templates", { max: LIMITS.templates, optional: true }).map(
      (value, i): InTemplate => {
        const where = `templates[${i}]`;
        const o = readObject(value, where);
        const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
        return {
          id,
          where,
          key: id ?? randomUUID(),
          name: at(`${where}.name`, () => templateName(o.name)),
          text: at(`${where}.text`, () => text(o.text ?? "", "The template", LIMITS.templateChars)),
        };
      },
    );
    const templateOf = (ref: unknown, where: string): string | null => {
      if (ref === null || ref === undefined || ref === "") return null;
      if (typeof ref !== "string") throw new DataFileError(where, "must be a template's id or name, or null");
      const found = templates.find((t) => t.id === ref.toLowerCase()) ?? templates.find((t) => sameName(t.name, ref));
      if (!found) throw new DataFileError(where, "isn't the id or name of one of the file's templates");
      return found.key;
    };
    // No zone is a whole day ahead of UTC: pages can't be for days after tomorrow.
    const lastDay = addDays(new Date().toISOString().slice(0, 10), 1);
    const journals: InJournal[] = [];
    readList(body.journals, "journals", { max: LIMITS.journals }).forEach((value, j) => {
      const where = `journals[${j}]`;
      const o = readObject(value, where);
      const id = readId(o.id, `${where}.id`, isUuid)?.toLowerCase() ?? null;
      const name = at(`${where}.name`, () => journalName(o.name));
      const clash = journals.find((other) => sameName(other.name, name));
      if (clash)
        throw new DataFileError(`${where}.name`, `${clash.where} is also called ${name}; journal names must differ`);
      const dates = new Map<string, string>();
      const pages = readList(o.pages, `${where}.pages`, { optional: true }).flatMap((page, p) => {
        const at_ = `${where}.pages[${p}]`;
        const po = readObject(page, at_);
        const day = at(`${at_}.date`, () => date(po.date));
        if (day > lastDay)
          throw new DataFileError(`${at_}.date`, "pages can't be written for days that haven't come yet");
        const twin = dates.get(day);
        if (twin) throw new DataFileError(`${at_}.date`, `${twin} is for the same day; a journal has one page a day`);
        dates.set(day, at_);
        const pageText = at(`${at_}.text`, () => text(po.text ?? "", "The page", LIMITS.pageChars));
        const pageMood = at(`${at_}.mood`, () => mood(po.mood));
        // An empty page is no page.
        return isEmpty(pageText, pageMood) ? [] : [{ where: at_, date: day, text: pageText, mood: pageMood }];
      });
      journals.push({
        id,
        where,
        key: id ?? randomUUID(),
        name,
        color: at(`${where}.color`, () => color(o.color)),
        template: templateOf(o.template, `${where}.template`),
        pages,
      });
    });
    const settings = body.settings === undefined ? null : at("settings", () => settingsValue(body.settings));
    return { templates, journals, settings };
  }

  return {
    exportData(owner: string): DataFile {
      const pages = new Map<string, PageRow[]>();
      for (const p of selectPages.all(owner) as unknown as PageRow[]) {
        pages.set(p.journal_id, [...(pages.get(p.journal_id) ?? []), p]);
      }
      const journals = (selectJournals.all(owner) as unknown as JournalRow[])
        .filter((j) => j.deleted_at === null)
        .map((j): DataJournal => ({
          id: j.id,
          name: j.name,
          color: j.color,
          template: j.template_id,
          pages: (pages.get(j.id) ?? []).map((p) => ({
            date: p.date,
            text: p.text,
            mood: p.mood,
            createdAt: p.created_at,
            updatedAt: p.updated_at,
          })),
        }));
      return dataFile("papyrus", {
        settings: settingsOf(owner),
        templates: selectTemplates.all(owner) as unknown as DataFile["templates"],
        journals,
      });
    },

    /** Makes the owner's journals, pages, templates and settings what the file says (only counts, if `preview`). */
    importData(owner: string, input: unknown, preview: boolean): ImportResult {
      const file = readFile(input);
      return previewOrApply(transaction, preview, () => {
        const usedBy = (stmt: typeof journalOwner) => (id: string) => {
          const row = stmt.get(id) as { owner: string } | undefined;
          return row !== undefined && row.owner !== owner;
        };
        const templates = mirror<TemplateRow, InTemplate>({
          existing: new Map((selectTemplates.all(owner) as unknown as TemplateRow[]).map((t) => [t.id, t])),
          incoming: file.templates,
          same: (s, t) => s.name === t.name && s.text === t.text,
          usedElsewhere: usedBy(templateOwner),
        });
        const rows = selectJournals.all(owner) as unknown as JournalRow[];
        const live = rows.filter((j) => j.deleted_at === null);
        const inBin = new Set(rows.filter((j) => j.deleted_at !== null).map((j) => j.id));
        const fileIds = new Set(file.journals.map((j) => j.id));
        // A journal's place counts against the journals kept on both sides.
        const savedPlace = new Map(live.filter((j) => fileIds.has(j.id)).map((j, i) => [j.id, i]));
        const filePlace = new Map(
          file.journals.filter((j) => j.id !== null && savedPlace.has(j.id)).map((j, i) => [j, i]),
        );
        const journals = mirror<JournalRow, InJournal>({
          existing: new Map(live.map((j) => [j.id, j])),
          incoming: file.journals,
          same: (s, j) =>
            s.name === j.name &&
            s.color === j.color &&
            s.template_id === j.template &&
            savedPlace.get(s.id) === filePlace.get(j),
          usedElsewhere: usedBy(journalOwner),
        });

        // Pages, by journal and date. Those of a journal coming back from the recycle bin are
        // replaced as a whole, as new ones; those of a journal going there count as deleted.
        const savedPages = new Map<string, Map<string, PageRow>>();
        for (const p of selectPages.all(owner) as unknown as PageRow[]) {
          let byDate = savedPages.get(p.journal_id);
          if (!byDate) savedPages.set(p.journal_id, (byDate = new Map()));
          byDate.set(p.date, p);
        }
        const pages: Counts = { added: 0, changed: 0, deleted: 0, unchanged: 0 };
        const pageWork: { journal: string; old: PageRow | undefined; page: InJournal["pages"][number] }[] = [];
        const pageGone: number[] = [];
        for (const j of file.journals) {
          const isLive = j.id !== null && savedPlace.has(j.id);
          const saved = isLive ? (savedPages.get(j.id!) ?? new Map<string, PageRow>()) : new Map<string, PageRow>();
          if (j.id !== null && inBin.has(j.id))
            for (const p of savedPages.get(j.id)?.values() ?? []) pageGone.push(p.id);
          for (const page of j.pages) {
            const old = saved.get(page.date);
            if (!old) pages.added++;
            else if (old.text === page.text && old.mood === page.mood) pages.unchanged++;
            else pages.changed++;
            if (!old || old.text !== page.text || old.mood !== page.mood) pageWork.push({ journal: j.key, old, page });
          }
          const kept = new Set(j.pages.map((p) => p.date));
          for (const [day, p] of saved) {
            if (!kept.has(day)) {
              pages.deleted++;
              pageGone.push(p.id);
            }
          }
        }
        for (const id of journals.remove) pages.deleted += savedPages.get(id)?.size ?? 0;

        const before = settingsOf(owner);
        const settingsChanged =
          file.settings !== null && JSON.stringify(before) !== JSON.stringify({ ...before, ...file.settings });
        const summary = {
          journals: journals.counts,
          pages,
          templates: templates.counts,
          settings: { added: 0, changed: settingsChanged ? 1 : 0, deleted: 0, unchanged: settingsChanged ? 0 : 1 },
        };
        if (!changesAnything(summary)) return summary;

        const fresh = journals.add.filter((j) => j.id === null || !inBin.has(j.id)).length;
        if (rows.length + fresh > LIMITS.journals) {
          throw new DataFileError("journals", `at most ${LIMITS.journals} journals (the recycle bin counts too)`);
        }

        const now = new Date().toISOString();
        for (const { item } of templates.change) {
          updateTemplate.run({ $id: item.id, $name: item.name, $text: item.text, $now: now });
        }
        for (const t of templates.add) {
          insertTemplate.run({ $id: t.key, $owner: owner, $name: t.name, $text: t.text, $now: now });
        }

        const journalValues = (j: InJournal, position: number) => ({
          $id: j.key,
          $name: j.name,
          $color: j.color,
          $template: j.template,
          $position: position,
          $now: now,
        });
        const position = new Map(file.journals.map((j, i) => [j, i]));
        for (const { item } of journals.change) updateJournal.run(journalValues(item, position.get(item)!));
        for (const j of journals.add) {
          if (j.id !== null && inBin.has(j.id)) updateJournal.run(journalValues(j, position.get(j)!));
          else insertJournal.run({ ...journalValues(j, position.get(j)!), $owner: owner });
        }
        // Journals in the recycle bin keep their places after the live ones.
        file.journals.forEach((j, i) => setPosition.run(i, j.key));
        for (const id of journals.remove) binJournal.run(now, id);
        for (const id of templates.remove) deleteTemplate.run(id);

        for (const id of pageGone) deletePage.run(id);
        for (const { journal, old, page } of pageWork) {
          const values = {
            $text: page.text,
            $search: normalize(page.text),
            $mood: page.mood,
            $words: countWords(page.text),
            $rev: (nextRev.get() as { value: number }).value,
            $now: now,
          };
          let id: number;
          if (old) {
            updatePage.run({ ...values, $id: old.id });
            deleteTags.run(old.id);
            id = old.id;
          } else {
            const row = insertPage.get({ ...values, $owner: owner, $journal: journal, $date: page.date }) as {
              id: number | bigint;
            };
            id = Number(row.id);
          }
          for (const tag of tagsOf(page.text)) insertTag.run(id, tag);
        }

        if (settingsChanged) upsertSettings.run(owner, JSON.stringify({ ...before, ...file.settings }));
        return summary;
      });
    },
  };
}
