"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { SAR, num } from "@/lib/format";

export type Row = { slug: string; name: string; district: string | null; city: string | null; address: string | null;
  delivery_fee: number; min_order: number; accepting_orders: boolean; distance_km: number | null; delivers: boolean | null; products: number };

export default function DirectoryClient({ initial }: { initial: Row[] }) {
  const [rows, setRows] = useState(initial);
  const [q, setQ] = useState("");
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [msg, setMsg] = useState("");
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(async () => {
      const { data, error } = await supabaseBrowser().rpc("store_directory", { p_lat: pos?.lat ?? null, p_lng: pos?.lng ?? null, p_q: q || null });
      if (error) setMsg("تعذّر تحميل البقالات"); else setRows((data ?? []) as Row[]);
    }, 250);
    return () => clearTimeout(t);
  }, [q, pos]);
  function locate() {
    if (!navigator.geolocation) return setMsg("المتصفح لا يدعم تحديد الموقع");
    setMsg("جارٍ تحديد موقعك...");
    navigator.geolocation.getCurrentPosition((p) => { setMsg(""); setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      () => setMsg("تعذّر تحديد الموقع. اسمح للمتصفح بالوصول إليه."));
  }
  const [sort, setSort] = useState<"near" | "free" | "open">("near");
  const list = [...rows].filter((s) => sort !== "open" || s.accepting_orders)
    .sort((a, b) => sort === "free" ? Number(a.delivery_fee) - Number(b.delivery_fee) : 0);
  return (
    <div className="page-plain"><div className="k-page">
      <div className="k-hero">
        <div className="k-addr"><span className="pin" aria-hidden>📍</span>
          <div style={{ flex: 1 }}><small>التوصيل إلى</small><b>{pos ? "موقعي الحالي" : "حدّد موقعك لعرض الأقرب"}</b></div>
          <Link href="/login" className="k-link">لأصحاب البقالات</Link></div>
        <div className="k-search"><span>⌕</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم البقالة أو الحي أو المدينة" aria-label="بحث" /></div>
        {msg && <span className="muted" role="status">{msg}</span>}
        <div className="k-hs">
          <div className="k-banner"><b>بقالة حيّك صارت أقرب</b><small>اطلب بالحبة أو العائلي أو الجملة، توصيل أو استلام</small></div>
          <div className="k-banner b2"><b>قسائم وخصومات يومية</b><small>تظهر داخل صفحة كل بقالة</small></div>
          <div className="k-banner b3"><b>تتبّع طلبك لحظة بلحظة</b><small>من التجهيز حتى باب بيتك</small></div>
        </div>
      </div>
      <div className="k-tools" style={{ paddingTop: 0, paddingBottom: 12 }}>
        <div className="k-fchips" role="group" aria-label="ترتيب">
          <button className={sort === "near" ? "on" : ""} aria-pressed={sort === "near"} onClick={() => { setSort("near"); if (!pos) locate(); }}>📍 الأقرب لي</button>
          <button className={sort === "free" ? "on" : ""} aria-pressed={sort === "free"} onClick={() => setSort("free")}>أقل رسوم توصيل</button>
          <button className={sort === "open" ? "on" : ""} aria-pressed={sort === "open"} onClick={() => setSort("open")}>مفتوح الآن</button>
        </div>
      </div>
      <div className="k-sec" style={{ paddingTop: 0 }}><h2>بقالات الحي <span className="muted" style={{ fontSize: 13, fontWeight: 500 }}>({num(list.length)})</span></h2></div>
      <div className="k-stores" style={{ marginTop: 10 }}>
        {list.map((s) => (
          <Link key={s.slug} href={`/shop/${s.slug}`} className="k-store" aria-label={`${s.name}${s.district ? "، حي " + s.district : ""}`}>
            <div className="cv" aria-hidden>{s.name.replace(/^بقالة\s*(ال)?/, "").slice(0, 1)}{!s.accepting_orders && <span className="closed">مغلق حاليًا</span>}</div>
            <div className="bd">
              <b>{s.name}</b>
              <div className="ln"><span>{[s.district && "حي " + s.district, s.city].filter(Boolean).join("، ") || s.address || "—"}</span>
                {s.distance_km != null && <><i className="dot" /><span>{num(s.distance_km)} كم</span></>}<i className="dot" /><span>{num(s.products)} منتج</span></div>
              <div className="ln">
                <span className={`k-tag ${Number(s.delivery_fee) ? "" : "ok"}`}>{Number(s.delivery_fee) ? `توصيل ${SAR(s.delivery_fee)}` : "توصيل مجاني"}</span>
                {Number(s.min_order) > 0 && <span>الحد الأدنى {SAR(s.min_order)}</span>}
                {s.delivers === false && <span className="k-tag">استلام فقط</span>}
              </div>
            </div>
          </Link>
        ))}
      </div>
      {!list.length && <p className="muted" style={{ padding: 14 }}>لا توجد بقالات مطابقة.</p>}
    </div></div>
  );
}
