import { NextResponse } from "next/server";
import { badRequest, mapError } from "@/server/http";
import { getRuntime } from "@/server/runtime";

const MENU_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** Start a session for a menu. The optional JSON body is { "menuId": string }. */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const runtime = await getRuntime();
    let menuId = runtime.menuId;
    const raw = await request.text();
    if (raw.trim() !== "") {
      let body: unknown;
      try {
        body = JSON.parse(raw) as unknown;
      } catch {
        return badRequest("Send a JSON body with menuId.");
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) {
        return badRequest("Send a JSON body with menuId.");
      }
      const requested = (body as Record<string, unknown>).menuId;
      if (requested !== undefined) {
        if (typeof requested !== "string" || requested.length > 80 || !MENU_ID_PATTERN.test(requested)) {
          return badRequest("The menu id is not valid.", "MENU_ID_INVALID");
        }
        menuId = requested;
      }
    }
    const snapshot = await runtime.session.start(menuId);
    const menu = await runtime.catalog.get(snapshot.menuId);
    return NextResponse.json({ ...snapshot, menu });
  } catch (error) {
    return mapError(error);
  }
}
