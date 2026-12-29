import type { DocumentType, FileType } from "@chatbot-ai/shared/schemas";

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

const TEXT_TYPES: Record<string, "text/plain" | "text/markdown" | "text/csv"> = {
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
};

/** Valid UTF-8 without the control characters that only binary files have. */
function isText(bytes: Uint8Array): boolean {
  if (bytes.some((byte) => byte < 32 && byte !== 9 && byte !== 10 && byte !== 12 && byte !== 13)) {
    return false;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

// A ZIP that unpacks to more than this is refused, as is one with more entries than this.
// An uploaded document is at most 4 MB, so a real Word or Excel file is far below both.
const MAX_ZIP_ENTRIES = 1_000;
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024;
const MAX_UNPACKED_RATIO = 100;

interface ZipEntry {
  name: string;
  size: number;
}

/**
 * The entries of a ZIP, read from its central directory without inflating anything. Null when it
 * is not a ZIP this code understands, which includes ZIP64.
 */
function zipEntries(bytes: Uint8Array): ZipEntry[] | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record is at most 22 bytes plus a 64 KB comment from the end.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65_557); at--) {
    if (startsWith(bytes, [0x50, 0x4b, 0x05, 0x06], at)) {
      end = at;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  const size = view.getUint32(end + 12, true);
  const offset = view.getUint32(end + 16, true);
  if (count === 0xffff || size === 0xffffffff || offset === 0xffffffff) return null;
  if (offset + size > bytes.length) return null;

  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = offset;
  for (let index = 0; index < count; index++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const unpacked = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    if (at + 46 + nameLength > bytes.length) return null;
    entries.push({
      name: decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      size: unpacked,
    });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Word and Excel files are ZIPs. A macro-enabled one (.docm, .xlsm) carries `vbaProject.bin`, so
 * it is refused, as is anything that unpacks too large.
 */
function zipDocumentType(bytes: Uint8Array): DocumentType | null {
  const entries = zipEntries(bytes);
  if (!entries || entries.length === 0 || entries.length > MAX_ZIP_ENTRIES) return null;
  const unpacked = entries.reduce((sum, entry) => sum + entry.size, 0);
  if (unpacked > MAX_UNPACKED_BYTES || unpacked > bytes.length * MAX_UNPACKED_RATIO) return null;
  if (entries.some(({ name }) => /vbaProject\.bin$/i.test(name))) return null;
  const names = new Set(entries.map(({ name }) => name));
  if (!names.has("[Content_Types].xml")) return null;
  if (names.has("word/document.xml")) return DOCX;
  if (names.has("xl/workbook.xml")) return XLSX;
  return null;
}

/**
 * The type by content. Text files have no signature, so only for real text does the name
 * choose between the accepted kinds. Null when the file is not accepted.
 */
export function detectType(bytes: Uint8Array, name: string): FileType | null {
  if (startsWith(bytes, [0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "image/webp";
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";

  const type = TEXT_TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""];
  return type && isText(bytes) ? type : null;
}

/**
 * The type of a knowledge base document: text, PDF, Word or Excel. No images, and nothing else.
 * Word and Excel are recognised by what is inside the ZIP, never by the name.
 */
export function detectDocumentType(bytes: Uint8Array, name: string): DocumentType | null {
  if (startsWith(bytes, ascii("%PDF-"))) return "application/pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return zipDocumentType(bytes);
  const type = TEXT_TYPES[name.split(".").at(-1)?.toLowerCase() ?? ""];
  return type && isText(bytes) ? type : null;
}
