// A line-by-line comparison of two versions of a page, for its public "Changes" view. Myers's
// algorithm, after trimming the lines both share at the start and the end; a very different pair
// of long texts is shown as all removed and all added rather than spending long on it.

export type DiffLine = { kind: "same" | "add" | "del"; text: string };

/** Beyond this many differing lines (on either side, after trimming), give up and replace. */
const MAX_EDITS = 4_000;

export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.replace(/\r\n?/g, "\n").split("\n");
  const b = after === "" ? [] : after.replace(/\r\n?/g, "\n").split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const head = a.slice(0, start).map((text) => ({ kind: "same", text }) as DiffLine);
  const tail = a.slice(endA).map((text) => ({ kind: "same", text }) as DiffLine);
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  return [...head, ...myers(midA, midB), ...tail];
}

function replaceAll(a: string[], b: string[]): DiffLine[] {
  return [
    ...a.map((text) => ({ kind: "del", text }) as DiffLine),
    ...b.map((text) => ({ kind: "add", text }) as DiffLine),
  ];
}

function myers(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return replaceAll(a, b);
  const max = Math.min(n + m, MAX_EDITS);
  const offset = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = false;
  for (let d = 0; d <= max && !found; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[offset + k - 1]! < v[offset + k + 1]!) ? v[offset + k + 1]! : v[offset + k - 1]! + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break;
      }
    }
  }
  if (!found) return replaceAll(a, b);

  // Walk back through the saved rows to recover the path.
  const out: DiffLine[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0; d--) {
    const row = trace[d]!;
    const k = x - y;
    const prevK = k === -d || (k !== d && row[offset + k - 1]! < row[offset + k + 1]!) ? k + 1 : k - 1;
    const prevX = row[offset + prevK]!;
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      out.push({ kind: "same", text: a[--x]! });
      y--;
    }
    if (d === 0) break;
    if (x === prevX) out.push({ kind: "add", text: b[--y]! });
    else out.push({ kind: "del", text: a[--x]! });
  }
  return out.reverse();
}
