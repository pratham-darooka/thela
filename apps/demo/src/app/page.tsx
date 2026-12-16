import type { Metadata } from "next";
import { Kiosk } from "@/components/kiosk";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const runtime = await getRuntime();
  return {
    title: `${runtime.menu.name} voice kiosk`,
    description: `Order from ${runtime.menu.name} by typing or speaking. Thela keeps a live order pad and updates the cart as you go.`,
  };
}

export default async function Home() {
  const runtime = await getRuntime();
  return <Kiosk menu={runtime.menu} providers={runtime.providers} />;
}
