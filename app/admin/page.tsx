import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPageSession } from "@/lib/server/guard";
import { isAuthEnabled, adminUsername } from "@/lib/server/session";
import { AdminUsers } from "@/components/AdminUsers";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin portal · Inoventra AI" };

export default async function AdminPage() {
  const session = await getPageSession();
  if (!session) redirect("/login");
  if (session.r !== "admin") redirect("/");
  return <AdminUsers authEnabled={isAuthEnabled()} adminName={adminUsername()} />;
}
