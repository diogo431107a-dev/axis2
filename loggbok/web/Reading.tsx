// The view mode: a note as formatted text, alone on the page. Being the page's own text rather than
// an edit field, the browser's read aloud reads it, starting at the title: the button comes last
// here, and the list isn't there at all.
import { memo, useEffect, useMemo } from "react";
import { Pencil } from "lucide-react";
import { markdown } from "./markdown.ts";

interface ReadingProps {
  title: string;
  content: string;
  /** What leaving it leads to: a note shared to read only can't be edited. */
  readOnly: boolean;
  onClose: () => void;
}

export function Reading({ title, content, readOnly, onClose }: ReadingProps) {
  useEffect(() => {
    scrollTo(0, 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="min-h-full bg-white">
      <Article title={title} content={content} />
      <div className="fixed inset-x-0 bottom-0 flex justify-end border-t border-gray-200 bg-white px-4 py-3 md:px-6">
        <button
          type="button"
          onClick={onClose}
          title="Esc"
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2 text-sm text-white
                     transition-colors hover:bg-indigo-700 active:bg-indigo-800"
        >
          {!readOnly && <Pencil className="h-4 w-4" />}
          {readOnly ? "Close" : "Edit"}
        </button>
      </div>
    </div>
  );
}

// Memoized: read aloud marks words inside this text, which a redraw would undo. lang="" because a
// note can be in any language, whatever the page's is.
const Article = memo(function Article({ title, content }: { title: string; content: string }) {
  const html = useMemo(() => ({ __html: markdown(content) }), [content]);
  return (
    <article lang="" className="mx-auto max-w-3xl px-4 pt-8 pb-28 md:px-10">
      <h1 className="mb-6 text-3xl font-bold break-words text-gray-800">{title.trim() || "Untitled"}</h1>
      <div className="note-text" dangerouslySetInnerHTML={html} />
    </article>
  );
});
