import { NextResponse } from "next/server";
import { mapError } from "@/server/http";
import { getRuntime } from "@/server/runtime";

/** List every menu the demo can open: seed menus plus imported ones. */
export async function GET(): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    return NextResponse.json({ menus: await runtime.catalog.list() });
  } catch (error) {
    return mapError(error);
  }
}
