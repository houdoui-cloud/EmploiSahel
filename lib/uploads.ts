import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { InputError } from "@/lib/errors";

const extensions = new Map<string, string>([
  [".pdf", ".pdf"],
  [".doc", ".doc"],
  [".docx", ".docx"],
]);

export function uploadDir() {
  const configured = process.env.UPLOAD_DIR;
  if (configured) return path.resolve(/* turbopackIgnore: true */ configured);
  return path.join(process.cwd(), "data", "uploads");
}

function looksValid(buffer: Buffer, ext: string) {
  if (buffer.length < 4) return false;
  if (ext === ".pdf") return buffer.subarray(0, 4).toString("utf8") === "%PDF";
  if (ext === ".docx") return buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (ext === ".doc") return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  return false;
}

export async function saveCv(file: File) {
  if (file.size <= 0 || file.size > 4 * 1024 * 1024) throw new InputError("cv");
  const original = file.name.replace(/[^\w.\- ()\u00C0-\u024f]+/g, "_").slice(0, 80);
  const ext = extensions.get(path.extname(original).toLowerCase());
  if (!ext) throw new InputError("cv");
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!looksValid(buffer, ext)) throw new InputError("cv");
  const storedName = `${randomUUID()}${ext}`;
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(/* turbopackIgnore: true */ dir, storedName), buffer);
  return { storedName, originalName: original || `cv${ext}` };
}
