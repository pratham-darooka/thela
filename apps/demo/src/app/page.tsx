import { Kiosk } from "@/components/kiosk";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export default async function Home() {
  const runtime = await getRuntime();
  return <Kiosk menu={runtime.menu} providers={runtime.providers} />;
}
