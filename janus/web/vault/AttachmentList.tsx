import { Download, FileKey, Paperclip } from "lucide-react";
import { formatBytes } from "@axis2/data-exchange/browser";
import type { EntryFile, SshKeyInfo } from "../../shared/protocol.ts";
import { fetchFile } from "../api.ts";
import { iconButton, smallButton } from "../ui/buttons.ts";
import { saveBlob } from "./files.ts";

interface AttachmentListProps {
  entryId: string;
  files: EntryFile[];
  onCopy: (kind: "public key" | "private key", value: string) => void;
  onError: (err: unknown) => void;
}

/** "Private key · ED25519 · has a passphrase" */
const summary = (key: SshKeyInfo) =>
  [key.kind === "private" ? "Private key" : "Public key", key.type, key.encrypted && "has a passphrase"]
    .filter(Boolean)
    .join(" · ");

/** An entry's files, to download, with what is known of those that are SSH keys. */
export function AttachmentList({ entryId, files, onCopy, onError }: AttachmentListProps) {
  const withContents = (file: EntryFile, use: (contents: Blob) => void | Promise<void>) => () =>
    void fetchFile(entryId, file.id).then(use).catch(onError);

  return (
    <ul className="space-y-2">
      {files.map((f) => {
        const key = f.ssh;
        const Icon = key ? FileKey : Paperclip;
        return (
          <li key={f.id} className="flex items-start gap-2 rounded-lg border border-gray-200 px-3 py-2">
            <Icon className="w-4 h-4 mt-1 shrink-0 text-gray-400" />
            <div className="flex-1 min-w-0">
              <p className="text-sm text-gray-800 break-all leading-6">
                {f.name} <span className="text-gray-400">({formatBytes(f.size)})</span>
              </p>
              {key && (
                <>
                  <p className="text-xs text-gray-500">{summary(key)}</p>
                  {key.fingerprint && (
                    <p className="font-mono text-xs text-gray-500 break-all select-all">{key.fingerprint}</p>
                  )}
                  <div className="mt-1.5 flex flex-wrap gap-2 empty:hidden">
                    {key.publicKey && (
                      <button
                        type="button"
                        className={smallButton}
                        onClick={() => onCopy("public key", key.publicKey!)}
                      >
                        Copy public key
                      </button>
                    )}
                    {key.kind === "private" && key.text && (
                      <button
                        type="button"
                        className={smallButton}
                        onClick={withContents(f, async (contents) => onCopy("private key", await contents.text()))}
                      >
                        Copy private key
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              className={iconButton}
              onClick={withContents(f, (contents) => saveBlob(f.name, contents))}
              aria-label={`Download ${f.name}`}
              title="Download"
            >
              <Download className="w-4 h-4" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
