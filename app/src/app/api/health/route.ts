import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    version: process.env.GIT_SHA ?? process.env.npm_package_version ?? "unknown",
  });
}
