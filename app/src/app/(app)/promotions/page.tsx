import { requireStore } from "@/lib/supabase-server";
import PromotionsClient from "./PromotionsClient";

export default async function Promotions() {
  const { sb, storeId, role } = await requireStore();
  if (role !== "owner" && role !== "manager") return <div className="card">العروض والقسائم متاحة للمالك والمدير فقط.</div>;
  const now = new Date().toISOString();
  const [{ data: offers }, { data: coupons }, { data: products }, { data: cats }, { data: store }] = await Promise.all([
    sb.from("price_offers").select("id,discount_pct,reason,starts_at,ends_at,products(name,price)").eq("store_id", storeId).gt("ends_at", now).order("ends_at"),
    sb.from("coupons").select("*").eq("store_id", storeId).order("created_at", { ascending: false }),
    sb.from("products").select("id,name,price,categories(name)").eq("store_id", storeId).eq("active", true).order("name"),
    sb.from("categories").select("id,name").eq("store_id", storeId).order("name"),
    sb.from("stores").select("slug").eq("id", storeId).single(),
  ]);
  return <PromotionsClient storeId={storeId} slug={store?.slug ?? ""} offers={(offers ?? []) as never} coupons={(coupons ?? []) as never}
    products={(products ?? []) as never} cats={cats ?? []} />;
}
