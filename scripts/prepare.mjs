import { mkdirSync } from "fs";
import path from "path";

const url = process.env.DATABASE_URL || "file:../data/emploisahel.db";
const file = url.startsWith("file:") ? url.slice("file:".length) : "";
if (file) {
  const absolute = path.isAbsolute(file) ? file : path.resolve("prisma", file);
  mkdirSync(path.dirname(absolute), { recursive: true });
}
mkdirSync(path.resolve(process.env.UPLOAD_DIR || path.join("data", "uploads")), { recursive: true });
