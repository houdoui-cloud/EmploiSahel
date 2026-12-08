import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const cookieName = "es_csrf";

function newToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function proxy(request: NextRequest) {
  const existing = request.cookies.get(cookieName)?.value;
  const token = existing || newToken();
  const headers = new Headers(request.headers);
  headers.set("x-es-csrf", token);
  const response = NextResponse.next({ request: { headers } });
  if (!existing) {
    response.cookies.set(cookieName, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico).*)"],
};
