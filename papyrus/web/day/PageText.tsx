import { useMemo } from "react";
import { go, opensElsewhere } from "../nav.ts";
import { markdown } from "./markdown.ts";

/** A page's text as it reads in the view mode: its Markdown shown, its #tags clickable. */
export function PageText({ text }: { text: string }) {
  const html = useMemo(() => markdown(text), [text]);
  return (
    <div
      className="page-text"
      onClick={(e) => {
        const tag = (e.target as HTMLElement).closest<HTMLElement>("a[data-tag]")?.dataset.tag;
        if (!tag || opensElsewhere(e)) return;
        e.preventDefault();
        go({ kind: "search", q: `#${tag}`, journalId: null });
      }}
      // markdown() escapes everything typed; only its own markup is HTML.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
