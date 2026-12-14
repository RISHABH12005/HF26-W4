import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Only the public production revision is exposed. Never return credentials,
// environment variables, repository data, or internal service information.
export function GET() {
  const commit = process.env.RENDER_GIT_COMMIT ?? "";
  const production = process.env.RENDER_SERVICE_ID === "srv-dbga9g142hec73e2cpgg"
    && process.env.RENDER_GIT_BRANCH === "main";
  if (!production || !/^[a-f0-9]{40}$/.test(commit)) {
    return NextResponse.json({ error: "Production revision unavailable" }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
  return NextResponse.json({ commit }, { headers: { "Cache-Control": "no-store" } });
}
