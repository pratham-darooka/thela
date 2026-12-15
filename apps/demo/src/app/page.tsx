import type { Metadata } from "next";
import { Kiosk } from "@/components/kiosk";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const runtime = await getRuntime();
  return {
    title: `${runtime.menu.name} voice kiosk · voice-kiosk demo`,
    description: `Voice ordering demo for ${runtime.menu.name}. Speak an order, confirm on screen, send it to the POS.`,
  };
}

export default async function Home() {
  const runtime = await getRuntime();
  return <Kiosk menu={runtime.menu} providers={runtime.providers} />;
}
