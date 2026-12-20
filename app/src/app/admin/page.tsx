import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase-server";
import AdminClient, { type A, type U, type Plan } from "./AdminClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "إدارة المنصة · بقالتي الذكية" };

export default async function Admin() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login?next=/admin");
  const { data: ok } = await sb.rpc("is_platform_admin");
  if (!ok) notFound();
  const [{ data }, { data: users }, { data: plans }] = await Promise.all([sb.rpc("admin_stores"), sb.rpc("admin_users"), sb.from("plans").select("*").order("sort")]);
  return <AdminClient rows={(data ?? []) as A[]} users={(users ?? []) as U[]} plans={(plans ?? []) as Plan[]} me={user.id} />;
}
