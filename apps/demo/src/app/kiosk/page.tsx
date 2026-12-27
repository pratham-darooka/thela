import type { Metadata } from "next";
import { Kiosk } from "@/components/kiosk";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const runtime = await getRuntime();
  return {
    title: `${runtime.menu.name} voice kiosk`,
    description: `Order from ${runtime.menu.name} by typing or speaking. Thela keeps a live order pad and prints a live order slip as you go.`,
  };
}

export default async function KioskPage() {
  const runtime = await getRuntime();
  const menus = await runtime.catalog.list();
  return <Kiosk initialMenu={runtime.menu} initialMenus={menus} providers={runtime.providers} />;
}
