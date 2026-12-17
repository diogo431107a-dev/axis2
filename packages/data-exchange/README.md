# @axis2/data-exchange

"Your data": one way for every module of Axis 2 to export a user's data as a JSON file, take it back after it was corrected with any tool, and hand out the user's attachments as a zip. Add it to a module with `"@axis2/data-exchange": "workspace:*"` in `dependencies`.

## The contract

### The file

```json
{
  "format": "valkyrie",
  "version": 2,
  "exportedAt": "2026-12-14T21:00:00.000Z",
  "boards": [{ "id": "…", "name": "Home", "lists": [] }]
}
```

- JSON, indented by 2 spaces, keys always in the same order, dates in ISO 8601, so diffs and line-based tools work.
- Every item has its `id`. `createdAt`, `updatedAt` and anything the module works out itself (balances, totals, which bullets refer to which file) are there to read and ignored on import.
- `version: 1` files are the old backups, without ids: they are refused.

### Importing: the file is the truth

1. The whole file is checked before anything is written. A bad file changes nothing, and the error says where it is: `boards[2].lists[0].cards[5].title: at most 200 characters`. The module's usual limits apply.
2. An item whose `id` is one of the user's own overwrites it. An item without an `id` is added. An `id` that nobody uses is added with that id, so an older export can bring deleted items back. An `id` of someone else's item is refused.
3. Every item of the user's that the file leaves out is deleted, or moved to the recycle bin in modules that have one.
4. What the module works out itself is worked out again, and open pages reload.
5. Attachments are listed in the file by `id`, `name`, `type` and `size`. An import can rename them or delete them (by leaving them out), not add them: their bytes aren't in the file. Janus is the exception: its attachments are mostly private keys, which a zip would leave unencrypted on the server's disk, so their contents are in the file (`data`, base64), and it has no zip.
6. `?preview=1` runs the import and undoes it, so the counts it answers are exactly what the import would do.

Althing and Angel Saga only export: their imports answer `405`.

### Routes

| Route                           | What it does                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `GET /api/data`                 | The data file, as a download named `<module>-YYYY-MM-DD.json`.                                   |
| `PUT /api/data[?preview=1]`     | Replaces the data with the file in the body. Answers `{ preview, summary }`, counts by kind.     |
| `GET /api/data/attachments`     | The zip's state: `none`, `working`, `ready` (with `bytes` and `expiresAt`) or `failed`.          |
| `POST /api/data/attachments`    | Starts building the zip, replacing an older one. `409` with no attachments, `507` short of disk. |
| `DELETE /api/data/attachments`  | Deletes the zip now.                                                                             |
| `GET /api/data/attachments.zip` | Downloads it. Byte ranges are allowed, so a broken download can resume.                          |

### The attachments zip

Built in the background into `$STATE_DIRECTORY/exports`, one per user (named by a hash of their id), one build at a time. Inside, each file is `<id>/<name>`, matching the ids in the data file, stored without compression; ZIP64 is used past 4 GiB. A build needs its own size plus 2 GiB of free disk. A ready zip is deleted `ARCHIVE_LIFETIME_MS` (48 hours) after it was made, by a sweep at start and every hour; the module also deletes the zips of users deleted from Heimdall.

## Server: `@axis2/data-exchange/server`

```ts
import { dataFile, dataRoutes, mirror, previewOrApply, readDataFile, createAttachmentArchives } from "@axis2/data-exchange/server";

app.use("/api/data", express.json({ limit: "32mb" })); // before the module's smaller limit
app.use(
  dataRoutes({
    module: "valkyrie",
    owner: (req) => auth.user(req).id,
    exportData: (owner) => store.exportData(owner), // dataFile("valkyrie", { boards })
    importData: (owner, file, preview) => store.importData(owner, file, preview),
    archives, // only with attachments: createAttachmentArchives({ dir, module, list })
  }),
);
```

| Export                                                | What it does                                                                                    |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `dataFile(format, body)`                              | The envelope: `{ format, version: 2, exportedAt, ...body }`.                                    |
| `readDataFile(input, format)`                         | Checks the envelope; refuses another module's file and version 1.                               |
| `readObject`, `readList`, `readText`, …               | Read one field or throw `DataFileError(where, message)`.                                        |
| `readId(value, where, valid?)`                        | An item's id, or null for a new item.                                                           |
| `mirror({ existing, incoming, same, usedElsewhere })` | What one kind of item gains, changes and loses: `{ add, change, remove, unchanged, counts }`.   |
| `previewOrApply(transaction, preview, work)`          | Runs the import in the module's transaction, and rolls it back for a preview.                   |
| `dataRoutes(options)`                                 | The routes above, as one middleware.                                                            |
| `createAttachmentArchives(options)`                   | Builds, sends, expires and deletes the zips. Call `forgetOwners(ids)` from `watchDeletedUsers`. |
| `writeZip(entries, file)`                             | The zip writer on its own.                                                                      |
| `sendDownload(res, name, type, text)`                 | Sends text as a file download (for extra formats such as Janus's CSV).                          |

## Browser: `@axis2/data-exchange/browser`

`downloadData()`, `previewImport(text)`, `applyImport(text)`, `attachmentStatus()`, `startAttachments()`, `deleteAttachments()`, `ATTACHMENTS_ZIP_URL` (a plain link, so a big zip streams to disk), `errorText(err)`, `formatBytes(n)`, and `WORDS`, the dialog's wording, so every module says the same thing.

Each module's "Your data…" dialog is the one place to get its data in and out, each format's export and import side by side. First **Everything, as JSON**: **Download**, and **Import…** (choose a file, see the counts with deletions in red, then **Replace my data**). Then the module's other formats, paired where both directions exist (Yggdrasil's OPML, Chronos's `.ics`, …), and, where there are attachments, **Attachments** (prepare a zip, download it until the time shown, delete it now). Actions on one item (exporting one calendar or one bullet) also stay where that item is.
