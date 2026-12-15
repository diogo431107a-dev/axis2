// The routes of "Your data", the same in every module:
//
//   GET    /api/data                    the data file
//   PUT    /api/data[?preview=1]        replace the data with a file (or count what that would do)
//   GET    /api/data/attachments        the zip's state
//   POST   /api/data/attachments        build the zip
//   DELETE /api/data/attachments        delete the zip now
//   GET    /api/data/attachments.zip    download it (ranges allowed, so it can resume)
//
// Mount it with app.use(dataRoutes(…)), without a path, after requireUser, and after a JSON body
// parser for /api/data that allows a whole file (32 MB or more).
import type { IncomingMessage, ServerResponse } from "node:http";
import { ArchiveError, type AttachmentArchives } from "./archives.ts";
import { DataFileError, dataFileName, dataFileText, type ImportResult } from "./file.ts";

type Next = (err?: unknown) => void;

export interface DataRoutesOptions {
  /** The module's name, for file names. */
  module: string;
  /** The signed-in user's id (auth.user(req).id). */
  owner: (req: IncomingMessage) => string;
  /** The owner's whole data file, made with dataFile(). */
  exportData: (owner: string) => object;
  /** Replaces the owner's data with the file, or only counts, for a preview. Leave out for export-only modules. */
  importData?: (owner: string, file: unknown, preview: boolean) => ImportResult;
  /** For modules with attachments. */
  archives?: AttachmentArchives;
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

/** Sends text as a download named `name`. */
export function sendDownload(res: ServerResponse, name: string, type: string, text: string): void {
  const body = Buffer.from(text, "utf8");
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${name}"`,
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/** Answers a DataFileError with 400 { error, code: "invalid", where }. Returns false for any other error. */
export function sendDataFileError(res: ServerResponse, err: unknown): boolean {
  if (!(err instanceof DataFileError)) return false;
  sendJson(res, 400, { error: err.message, code: "invalid", where: err.where });
  return true;
}

export function dataRoutes(options: DataRoutesOptions) {
  const { module, archives } = options;
  return (req: IncomingMessage, res: ServerResponse, next: Next): void => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    const method = req.method ?? "GET";
    try {
      if (path === "/api/data") {
        if (method === "GET" || method === "HEAD") {
          return sendDownload(
            res,
            dataFileName(module),
            "application/json; charset=utf-8",
            dataFileText(options.exportData(options.owner(req))),
          );
        }
        if (method === "PUT") {
          if (!options.importData) {
            return sendJson(
              res,
              405,
              { error: `${module} data can be exported but not imported`, code: "export-only" },
              { Allow: "GET" },
            );
          }
          const body = (req as IncomingMessage & { body?: unknown }).body;
          if (body === undefined) return sendJson(res, 400, { error: "Send the file as JSON", code: "invalid" });
          const preview = new URL(req.url ?? "/", "http://x").searchParams.get("preview") === "1";
          try {
            return sendJson(res, 200, options.importData(options.owner(req), body, preview));
          } catch (err) {
            if (sendDataFileError(res, err)) return;
            throw err;
          }
        }
        return sendJson(res, 405, { error: "Use GET or PUT" }, { Allow: options.importData ? "GET, PUT" : "GET" });
      }
      if (archives && path === "/api/data/attachments") {
        const owner = options.owner(req);
        if (method === "GET") return sendJson(res, 200, archives.status(owner));
        if (method === "POST") {
          try {
            return sendJson(res, 202, archives.start(owner));
          } catch (err) {
            if (err instanceof ArchiveError) return sendJson(res, err.status, { error: err.message });
            throw err;
          }
        }
        if (method === "DELETE") {
          archives.remove(owner);
          return sendJson(res, 200, archives.status(owner));
        }
        return sendJson(res, 405, { error: "Use GET, POST or DELETE" }, { Allow: "GET, POST, DELETE" });
      }
      if (archives && path === "/api/data/attachments.zip") {
        if (method === "GET" || method === "HEAD") return archives.send(req, res, options.owner(req));
        return sendJson(res, 405, { error: "Use GET" }, { Allow: "GET" });
      }
    } catch (err) {
      return next(err);
    }
    next();
  };
}
