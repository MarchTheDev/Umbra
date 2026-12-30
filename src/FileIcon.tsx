import { File, FileImage, FileSpreadsheet, FileText, FileType, type LucideIcon } from "lucide-react";
import type { Entry } from "./api";
import { kindOf } from "./library";

const ICONS: Record<string, LucideIcon> = { image: FileImage, pdf: FileType, word: FileText, sheet: FileSpreadsheet, text: FileText };

export function FolderShape({ size = 20 }: { size?: number }) {
  return (
    <svg className="folder-shape" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path className="folder-back" d="M2 6.5A2.5 2.5 0 0 1 4.500 4h4.300c.700 0 1.300.300 1.800.800L12 6.500h7.500A2.500 2.500 0 0 1 22 9v8H2Z" />
      <path className="folder-front" d="M2 10.500A1.500 1.500 0 0 1 3.500 9h17a1.500 1.500 0 0 1 1.500 1.500v7a2.500 2.500 0 0 1-2.500 2.500h-15A2.500 2.500 0 0 1 2 17.500Z" />
    </svg>
  );
}

export function FileIcon({ entry, size = 20 }: { entry: Pick<Entry, "path" | "folder">; size?: number }) {
  if (entry.folder) return <FolderShape size={size} />;
  const kind = kindOf(entry);
  const Icon = ICONS[kind] ?? File;
  return <Icon className={`kind-${kind}`} size={size} strokeWidth={1.7} aria-hidden="true" />;
}
