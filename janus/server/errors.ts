import type { ErrorCode } from "../shared/protocol.ts";

/** A request the vault refuses, with the HTTP status to answer. */
export class VaultError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;
  constructor(status: number, message: string, code?: ErrorCode) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function forbidden(message: string): never {
  throw new VaultError(403, message, "forbidden");
}

export function invalid(message: string): never {
  throw new VaultError(400, message, "invalid");
}
