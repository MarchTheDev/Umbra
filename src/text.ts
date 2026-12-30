export const LARGEST_TEXT = 2 * 1024 * 1024;

export interface FileText {
  text: string;
  /** How lines end in the file. The text itself always has plain line ends. */
  windowsLines: boolean;
  /** Whether the file starts with the mark some programs need to read accents. */
  marked: boolean;
}

export function decodeText(data: Uint8Array): FileText {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder("windows-1252").decode(data);
  }
  return { text: text.replaceAll("\r\n", "\n"), windowsLines: text.includes("\r\n"), marked: data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf };
}

export function writeText({ text, windowsLines, marked }: FileText): Uint8Array {
  return new TextEncoder().encode((marked ? "\ufeff" : "") + (windowsLines ? text.replaceAll("\n", "\r\n") : text));
}

export async function readText(url: string, signal?: AbortSignal): Promise<FileText> {
  const answer = await fetch(url, { signal });
  if (!answer.ok) throw new Error("The file could not be read.");
  return decodeText(new Uint8Array(await answer.arrayBuffer()));
}
