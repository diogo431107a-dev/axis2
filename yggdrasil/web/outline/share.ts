// Requests about sharing, on behalf of the page's user. Changes come back to the page as a "rev"
// event, like any other change, so the outline and sidebar follow by themselves.
import { USER_HEADER } from "../../shared/protocol.ts";
import type { Outliner } from "../model/outliner.ts";

/** A request the API refused, with its sentence for people. */
export class ShareError extends Error {}

export async function shareRequest<T>(o: Outliner, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { [USER_HEADER]: o.userId, ...(body !== undefined && { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ShareError("Yggdrasil can't be reached. Check your connection.");
  }
  if (res.status === 409) location.reload(); // someone else signed in, in another tab
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ShareError(
      res.status === 401 ? "Your session has ended. Sign in again." : error || `Error ${res.status}`,
    );
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Takes a bullet shared with the user off their list. Its owner can share it again. */
export async function leaveShared(o: Outliner, id: string): Promise<void> {
  try {
    await shareRequest(o, "DELETE", `/api/nodes/${id}/shares/me`);
  } catch (err) {
    o.notice(err instanceof ShareError ? err.message : "Something went wrong. Try again in a moment.");
  }
}
