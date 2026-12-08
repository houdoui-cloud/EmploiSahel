import { cookies, headers } from "next/headers";
import { InputError } from "@/lib/errors";
import { tokensMatch } from "@/lib/password";

export async function csrfToken() {
  const header = (await headers()).get("x-es-csrf");
  if (header) return header;
  return (await cookies()).get("es_csrf")?.value || "";
}

export async function assertCsrf(formData: FormData) {
  const expected = (await cookies()).get("es_csrf")?.value || "";
  const given = String(formData.get("csrf") || "");
  if (!expected || !given || !tokensMatch(expected, given)) throw new InputError("csrf");
}
