import { requireStore } from "@/lib/supabase-server";
import AnalyticsClient, { type An } from "./AnalyticsClient";

export default async function Analytics({ searchParams }: { searchParams: Promise<{ d?: string }> }) {
  const { sb, storeId, storeName, role } = await requireStore();
  if (role !== "owner" && role !== "manager") return <div className="card">الإحصائيات متاحة للمالك والمدير فقط.</div>;
  const d = [7, 30, 90].includes(Number((await searchParams).d)) ? Number((await searchParams).d) : 30;
  const { data, error } = await sb.rpc("store_analytics", { p_store: storeId, p_days: d });
  if (error || !data) return <div className="err">تعذّر تحميل الإحصائيات: {error?.message}</div>;
  return <AnalyticsClient a={data as An} store={storeName} />;
}
