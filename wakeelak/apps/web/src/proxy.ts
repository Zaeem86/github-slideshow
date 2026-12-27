import { NextResponse, type NextRequest } from "next/server";

/**
 * A support visit is read-only. While its cookie is there, this browser may only read: every change in the app
 * (server actions are POSTs) is refused here, whatever page sends it. Actions also check for themselves.
 */
export function proxy(req: NextRequest) {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS" && req.cookies.has("wk_support")) {
    return new NextResponse("Support access is read-only", { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
