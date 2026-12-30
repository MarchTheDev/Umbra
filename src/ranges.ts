/** Reads which pages are meant, such as `1-3, 5`. Each part becomes a file of its own. */
export function pageRanges(typed: string, count: number): [first: number, last: number][] {
  const parts = typed.split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error("Click the pages you want, or type them, such as 1-3, 5.");
  return parts.map((part) => {
    const found = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    const first = Number(found?.[1]);
    const last = Number(found?.[2] ?? found?.[1]);
    if (!found || first < 1 || last < first) throw new Error(`"${part}" is not a page or a range such as 1-3.`);
    if (last > count) throw new Error(`This PDF has only ${count} ${count === 1 ? "page" : "pages"}.`);
    return [first, last];
  });
}

/** The pages in what was typed so far, as far as it makes sense. */
export function pagesIn(typed: string, count: number): number[] {
  const pages = typed.split(",").flatMap((part) => {
    try {
      return pageRanges(part, count).flatMap(([first, last]) => Array.from({ length: last - first + 1 }, (_, index) => first + index));
    } catch {
      return [];
    }
  });
  return [...new Set(pages)].sort((a, b) => a - b);
}

/** Writes pages down as ranges, such as 1-3, 5. */
export function rangesOf(pages: number[]): string {
  const ranges: [number, number][] = [];
  for (const page of [...pages].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && page === last[1] + 1) last[1] = page;
    else ranges.push([page, page]);
  }
  return ranges.map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`)).join(", ");
}
