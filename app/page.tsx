import { redirect } from "next/navigation";
import { ChatApp } from "@/components/ChatApp";
import { getPageSession } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getPageSession();
  if (!session) redirect("/login");
  // Admin gets the full portal; users get the same layout with admin features removed.
  return <ChatApp role={session.r} username={session.u} />;
}
