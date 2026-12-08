import { appendFile, mkdir } from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";

export type Mail = { to: string; subject: string; text: string };

function logPath() {
  if (process.env.MAIL_LOG) return path.resolve(/* turbopackIgnore: true */ process.env.MAIL_LOG);
  return path.join(process.cwd(), "data", "mail.log");
}

async function remember(message: Mail) {
  const file = logPath();
  await mkdir(path.dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify({ ...message, at: new Date().toISOString() })}\n`);
}

export async function sendEmail(message: Mail) {
  await remember(message);
  const provider = (process.env.EMAIL_PROVIDER || "console").toLowerCase();
  const from = process.env.EMAIL_FROM || "EmploiSahel <noreply@localhost>";

  if (provider === "resend" && process.env.RESEND_API_KEY) {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
    });
    if (!response.ok) throw new Error(`Resend ${response.status}`);
    return;
  }

  if (provider === "smtp" && process.env.SMTP_HOST) {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD || "" }
        : undefined,
    });
    await transport.sendMail({ from, to: message.to, subject: message.subject, text: message.text });
    return;
  }

  console.log(`\n[courriel]\nÀ : ${message.to}\nObjet : ${message.subject}\n${message.text}\n`);
}
