import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { InputError } from "@/lib/errors";

const cvExt = new Map([
  [".pdf", "application/pdf"],
  [".doc", "application/msword"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
]);

const logoExt = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
]);

function localRoot() {
  const configured = process.env.UPLOAD_DIR;
  if (configured) return path.resolve(/* turbopackIgnore: true */ configured);
  return path.join(process.cwd(), "data", "uploads");
}

function s3Ready() {
  return Boolean(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY);
}

function s3() {
  return new S3Client({
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE !== "false",
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "",
    },
  });
}

function safeName(name: string) {
  return name.replace(/[^\w.\- ()\u00C0-\u024f]+/g, "_").slice(0, 80);
}

function looksValid(buffer: Buffer, ext: string) {
  if (buffer.length < 4) return false;
  if (ext === ".pdf") return buffer.subarray(0, 4).toString("utf8") === "%PDF";
  if (ext === ".docx") return buffer[0] === 0x50 && buffer[1] === 0x4b;
  if (ext === ".doc") return buffer[0] === 0xd0 && buffer[1] === 0xcf && buffer[2] === 0x11 && buffer[3] === 0xe0;
  if (ext === ".png") return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (ext === ".jpg" || ext === ".jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (ext === ".webp") return buffer.subarray(0, 4).toString("utf8") === "RIFF" && buffer.subarray(8, 12).toString("utf8") === "WEBP";
  return false;
}

export function contentTypeFor(key: string) {
  const ext = path.extname(key).toLowerCase();
  return cvExt.get(ext) || logoExt.get(ext) || "application/octet-stream";
}

export function assertKey(key: string) {
  if (!/^(cv|logo)\/[a-zA-Z0-9-]+\.(pdf|doc|docx|png|jpe?g|webp)$/.test(key)) {
    throw new InputError("introuvable");
  }
  return key;
}

export async function storeBuffer(group: "cv" | "logo", buffer: Buffer, ext: string) {
  const key = `${group}/${randomUUID()}${ext}`;
  if (s3Ready()) {
    await s3().send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: contentTypeFor(key),
      }),
    );
    return key;
  }
  const full = path.join(/* turbopackIgnore: true */ localRoot(), key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buffer);
  return key;
}

export async function readStored(key: string) {
  const safe = assertKey(key);
  if (s3Ready()) {
    const result = await s3().send(new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: safe }));
    const bytes = await result.Body?.transformToByteArray();
    if (!bytes) throw new InputError("introuvable");
    return Buffer.from(bytes);
  }
  return readFile(path.join(/* turbopackIgnore: true */ localRoot(), safe));
}

async function storeChecked(file: File, group: "cv" | "logo") {
  const allowed = group === "cv" ? cvExt : logoExt;
  const max = group === "cv" ? 4 * 1024 * 1024 : 1024 * 1024;
  if (file.size <= 0 || file.size > max) throw new InputError(group === "cv" ? "cv" : "logo");
  const filename = safeName(file.name);
  const ext = path.extname(filename).toLowerCase();
  if (!allowed.has(ext)) throw new InputError(group === "cv" ? "cv" : "logo");
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!looksValid(buffer, ext)) throw new InputError(group === "cv" ? "cv" : "logo");
  const key = await storeBuffer(group, buffer, ext);
  return { key, filename: filename || `fichier${ext}` };
}

export function storeCv(file: File) {
  return storeChecked(file, "cv");
}

export function storeLogo(file: File) {
  return storeChecked(file, "logo");
}
