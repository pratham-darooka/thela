import type { Metadata } from "next";
import { CoffeeSite } from "@/components/coffee/coffee-site";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: { absolute: "Thela Coffee · Coffee, ordered out loud." },
    description:
      "A small coffee counter and live demo of Thela, the open-source voice ordering layer. Five drinks, real customisations, one slip that prints as you speak.",
  };
}

export default async function Home() {
  const runtime = await getRuntime();
  return <CoffeeSite menu={runtime.menu} providers={runtime.providers} />;
}
