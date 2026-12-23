import Nav from "@/components/Nav";
import { redirect } from "next/navigation";
import { requireStore } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export default async function Shell({ children }: { children: React.ReactNode }) {
  const { sb, storeId, storeName, role, stores } = await requireStore();
  if (role === "driver") redirect("/driver");
  const [{ count }, { count: drafts }, { count: newOrders }, { data: admin }, { data: st }] = await Promise.all([
    sb.from("stock_alerts").select("*", { count: "exact", head: true }).eq("store_id", storeId),
    sb.from("purchase_orders").select("*", { count: "exact", head: true }).eq("store_id", storeId).in("status", ["draft", "approved"]),
    sb.from("orders").select("*", { count: "exact", head: true }).eq("store_id", storeId).eq("status", "new"),
    sb.rpc("is_platform_admin"),
    sb.from("stores").select("review_status,review_note").eq("id", storeId).single(),
  ]);
  return (
    <div className="app">
      <Nav storeName={storeName} storeId={storeId} stores={stores} admin={!!admin} alerts={count ?? 0} drafts={drafts ?? 0} newOrders={newOrders ?? 0} />
      <main><div className="wrap">
        {st?.review_status === "pending" && <div className="banner-note" role="status">بقالتك قيد مراجعة إدارة المنصة. جهّز منتجاتك الآن، وستظهر للعملاء فور الاعتماد.</div>}
        {st?.review_status === "rejected" && <div className="err" role="alert">لم يُعتمد ظهور بقالتك للعملاء{st.review_note ? `: ${st.review_note}` : ""}. حدّث بياناتك من الإعدادات وتواصل مع إدارة المنصة.</div>}
        {children}</div></main>
    </div>
  );
}
