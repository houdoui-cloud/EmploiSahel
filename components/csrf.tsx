import { csrfToken } from "@/lib/csrf";

export async function CsrfField() {
  const token = await csrfToken();
  return <input type="hidden" name="csrf" value={token} />;
}
