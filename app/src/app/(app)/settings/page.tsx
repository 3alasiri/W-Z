import { requireStore } from "@/lib/supabase-server";
import SettingsClient from "./SettingsClient";

export default async function Settings() {
  const { sb, storeId, role } = await requireStore();
  const [{ data }, { data: { user } }] = await Promise.all([sb.from("stores").select("*").eq("id", storeId).single(), sb.auth.getUser()]);
  return <SettingsClient s={data} canEdit={role === "owner" || role === "manager"} email={user?.email ?? ""} role={role} />;
}
