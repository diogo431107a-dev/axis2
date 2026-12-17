// fetch() for Janus's API. Like apiFetch from heimdall-client, but it names the page's user in
// every request (USER_HEADER) and keeps the status and code of a refusal, so the page can tell a
// conflict (someone edited the entry elsewhere) from any other error.
import { SignedOutError } from "@axis2/heimdall-client/browser";
import { USER_HEADER, type ApiError, type ErrorCode } from "../shared/protocol.ts";

/** The API refused a request, or couldn't be reached (status 0). */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;
  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let pageUser: string | null = null;

/** From now on, requests say they come from this user's page. */
export function setPageUser(userId: string): void {
  pageUser = userId;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
}

/** fetch(), answering only what succeeded; throws SignedOutError or ApiFailure. */
async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (pageUser) headers[USER_HEADER] = pageUser;
  let res: Response;
  try {
    res = await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiFailure(0, "Janus can't be reached. Check your connection and try again.");
  }
  if (res.status === 401) {
    const { loginUrl } = (await res.json().catch(() => ({}))) as { loginUrl?: string };
    if (!loginUrl) throw new ApiFailure(401, "Not signed in");
    throw new SignedOutError(loginUrl);
  }
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: res.statusText }))) as ApiError;
    // Someone else signed in (in another tab): this page must not show or change their vault.
    if (err.code === "other-user") location.reload();
    throw new ApiFailure(res.status, err.error || `Error ${res.status}`, err.code);
  }
  return res;
}

export async function api<T>(path: string, options?: RequestOptions): Promise<T> {
  const res = await request(path, options);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** The contents of an attached file. */
export async function fetchFile(entryId: string, fileId: string): Promise<Blob> {
  const res = await request(`/api/entries/${entryId}/attachments/${fileId}`);
  try {
    return await res.blob();
  } catch {
    throw new ApiFailure(0, "The download was cut off. Try again.");
  }
}

/** A sentence for an error from api(), for a notice on the page. */
export function describeError(err: unknown): string {
  if (err instanceof ApiFailure) return err.message;
  console.error(err);
  return "Something went wrong. Try again in a moment.";
}
