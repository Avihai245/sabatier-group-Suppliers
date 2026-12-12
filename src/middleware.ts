import { NextResponse, type NextRequest } from "next/server";

// Per-request script nonce: only scripts that Next.js itself emits (they carry the nonce) and the scripts they load
// may run, so injected inline markup cannot execute. Styles keep 'unsafe-inline' (React style attributes need it).
function csp(nonce: string) {
  const dev = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

// Also exposes the pathname to server components (used for setup redirect + active nav).
export function middleware(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = csp(nonce);
  const h = new Headers(req.headers);
  h.set("x-pathname", req.nextUrl.pathname);
  h.set("x-nonce", nonce);
  h.set("Content-Security-Policy", policy); // Next.js reads the nonce from here and stamps its own scripts
  const res = NextResponse.next({ request: { headers: h } });
  res.headers.set("Content-Security-Policy", policy);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|fonts).*)"] };
