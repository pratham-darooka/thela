import type { Metadata } from "next";
import { Landing } from "@/components/landing/landing";
import { buildShowcaseReceipt } from "@/lib/showcase";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const runtime = await getRuntime();
  return {
    title: { absolute: "Thela · Say it once. Watch the order build." },
    description: `The open-source voice layer for restaurant kiosks. Try the live ${runtime.menu.name} kiosk, import any menu, and inspect the source.`,
  };
}

export default async function Home() {
  const runtime = await getRuntime();
  const menus = await runtime.catalog.list();
  const receipt = buildShowcaseReceipt(runtime.menu);
  return (
    <Landing initialMenu={runtime.menu} initialMenus={menus} providers={runtime.providers} receipt={receipt} />
  );
}
