import { NextResponse } from "next/server";
import { mapError } from "@/server/http";
import { getRuntime } from "@/server/runtime";

export async function POST(): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    const snapshot = await runtime.session.start(runtime.menuId);
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapError(error);
  }
}
