import { requireStore } from "@/lib/supabase-server";
import WarehousesClient from "./WarehousesClient";

export default async function Warehouses() {
  const { sb, storeId, role } = await requireStore();
  const [{ data: locs }, { data: batches }] = await Promise.all([
    sb.from("locations").select("id,name,kind").eq("store_id", storeId).order("kind", { ascending: false }).order("name"),
    sb.from("batches").select("id,qty,expiry_date,unit_cost,location_id,products(name,barcode)").eq("store_id", storeId).gt("qty", 0).order("expiry_date", { nullsFirst: false }),
  ]);
  return <WarehousesClient storeId={storeId} locs={locs ?? []} batches={(batches ?? []) as never} canEdit={["owner", "manager", "stock"].includes(role)} />;
}
