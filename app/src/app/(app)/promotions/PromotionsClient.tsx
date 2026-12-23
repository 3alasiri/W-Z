"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { SAR, num } from "@/lib/format";

type Offer = { id: string; discount_pct: number; reason: string | null; starts_at: string; ends_at: string; products: { name: string; price: number } | null };
type Coupon = { id: string; code: string; title: string | null; kind: "pct" | "amount"; value: number; max_discount: number | null; min_order: number; max_uses: number | null;
  per_customer: number; used_count: number; is_public: boolean; active: boolean; starts_at: string; ends_at: string | null };
type Prod = { id: string; name: string; price: number; categories: { name: string } | null };
const day = (d: string) => new Date(d).toLocaleDateString("ar-SA", { day: "numeric", month: "short" });
const left = (d: string) => Math.max(0, Math.ceil((new Date(d).getTime() - Date.now()) / 864e5));

export default function PromotionsClient({ storeId, slug, offers, coupons, products, cats }:
  { storeId: string; slug: string; offers: Offer[]; coupons: Coupon[]; products: Prod[]; cats: { id: string; name: string }[] }) {
  const r = useRouter(); const sb = supabaseBrowser();
  const [tab, setTab] = useState<"offers" | "coupons">("offers");
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null); const [busy, setBusy] = useState(false);
  const [of, setOf] = useState({ scope: "product", product: "", cat: "", pct: "15", days: "7", reason: "" });
  const [cf, setCf] = useState({ code: "", title: "", kind: "pct", value: "10", max_discount: "", min_order: "0", max_uses: "", per_customer: "1", days: "30", is_public: true });
  const done = (ok: boolean, t: string) => { setMsg({ ok, t }); setBusy(false); if (ok) r.refresh(); };

  async function addOffer(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const pct = Number(of.pct), days = Number(of.days), reason = of.reason || null;
    if (of.scope === "product") {
      const { error } = await sb.rpc("create_offer", { p_product: of.product, p_pct: pct, p_days: days, p_reason: reason });
      return done(!error, error?.message ?? "أُضيف العرض وظهر للعملاء فورًا");
    }
    const { data, error } = await sb.rpc("create_category_offer", { p_category: of.cat, p_pct: pct, p_days: days, p_reason: reason });
    done(!error, error?.message ?? `أُضيف العرض على ${num(data ?? 0)} منتج`);
  }
  async function endOffer(id: string) { setBusy(true); const { error } = await sb.rpc("end_offer", { p_offer: id }); done(!error, error?.message ?? "أُوقف العرض"); }

  async function addCoupon(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const n = (v: string) => (v.trim() === "" ? null : Number(v));
    const { error } = await sb.from("coupons").insert({
      store_id: storeId, code: cf.code.trim().toUpperCase(), title: cf.title || null, kind: cf.kind, value: Number(cf.value),
      max_discount: cf.kind === "pct" ? n(cf.max_discount) : null, min_order: Number(cf.min_order || 0), max_uses: n(cf.max_uses),
      per_customer: Number(cf.per_customer || 1), is_public: cf.is_public,
      ends_at: cf.days ? new Date(Date.now() + Number(cf.days) * 864e5).toISOString() : null,
    });
    if (error) return done(false, error.code === "23505" ? "هذا الرمز مستخدم من قبل" : error.message.includes("code_check") ? "الرمز من 3 إلى 20 حرفًا إنجليزيًا أو رقمًا" : error.message);
    setCf({ ...cf, code: "", title: "" }); done(true, "أُنشئت القسيمة");
  }
  async function toggle(c: Coupon) { setBusy(true); const { error } = await sb.from("coupons").update({ active: !c.active }).eq("id", c.id); done(!error, error?.message ?? (c.active ? "أُوقفت القسيمة" : "فُعّلت القسيمة")); }

  const status = (c: Coupon) => !c.active ? ["p-bad", "موقوفة"] : c.ends_at && new Date(c.ends_at) < new Date() ? ["p-warn", "منتهية"]
    : c.max_uses && c.used_count >= c.max_uses ? ["p-warn", "نفدت"] : ["p-ok", "فعّالة"];
  const live = coupons.filter((c) => status(c)[1] === "فعّالة").length;

  return (
    <div className="wrap">
      <div className="head"><div><h1>العروض والقسائم</h1><div className="sub">خصومات على المنتجات والأقسام، وقسائم يدخلها العميل عند الدفع</div></div>
        {slug && <a className="btn ghost" href={`/shop/${slug}`} target="_blank" rel="noreferrer">معاينة صفحة البقالة</a>}</div>
      <div className="grid g4">
        <div className="card kpi"><div className="l">عروض فعّالة</div><div className="v">{num(offers.length)}</div></div>
        <div className="card kpi"><div className="l">قسائم فعّالة</div><div className="v">{num(live)}</div></div>
        <div className="card kpi"><div className="l">مرات استخدام القسائم</div><div className="v">{num(coupons.reduce((a, c) => a + c.used_count, 0))}</div></div>
        <div className="card kpi"><div className="l">ينتهي خلال يومين</div><div className="v">{num(offers.filter((o) => left(o.ends_at) <= 2).length)}</div></div>
      </div>
      <div className="seg" style={{ alignSelf: "flex-start" }} role="tablist">
        <button role="tab" aria-selected={tab === "offers"} className={tab === "offers" ? "on" : ""} onClick={() => setTab("offers")}>العروض والخصومات</button>
        <button role="tab" aria-selected={tab === "coupons"} className={tab === "coupons" ? "on" : ""} onClick={() => setTab("coupons")}>القسائم</button>
      </div>
      {msg && <div className={msg.ok ? "okmsg" : "err"} role="status">{msg.t}</div>}

      {tab === "offers" ? (<>
        <form className="card list" onSubmit={addOffer}><h2>عرض جديد</h2>
          <div className="form">
            <div className="field"><label htmlFor="os">يشمل</label><select id="os" value={of.scope} onChange={(e) => setOf({ ...of, scope: e.target.value })}>
              <option value="product">منتج واحد</option><option value="cat">قسم كامل</option></select></div>
            {of.scope === "product"
              ? <div className="field"><label htmlFor="op">المنتج</label><select id="op" required value={of.product} onChange={(e) => setOf({ ...of, product: e.target.value })}>
                  <option value="">اختر منتجًا</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name} · {SAR(p.price)}</option>)}</select></div>
              : <div className="field"><label htmlFor="oc">القسم</label><select id="oc" required value={of.cat} onChange={(e) => setOf({ ...of, cat: e.target.value })}>
                  <option value="">اختر قسمًا</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
            <div className="field"><label htmlFor="opct">نسبة الخصم ٪</label><input id="opct" type="number" min={1} max={90} required value={of.pct} onChange={(e) => setOf({ ...of, pct: e.target.value })} /></div>
            <div className="field"><label htmlFor="od">المدة (أيام)</label><input id="od" type="number" min={1} max={60} required value={of.days} onChange={(e) => setOf({ ...of, days: e.target.value })} /></div>
            <div className="field"><label htmlFor="or">الوصف (اختياري)</label><input id="or" value={of.reason} placeholder="مثال: عرض نهاية الأسبوع" onChange={(e) => setOf({ ...of, reason: e.target.value })} /></div>
            <button className="btn" disabled={busy}>إضافة العرض</button>
          </div>
          {of.scope === "product" && of.product && (() => { const p = products.find((x) => x.id === of.product); return p ? <div className="muted" style={{ fontSize: 13 }}>
            السعر بعد الخصم: <b>{SAR(Number(p.price) * (1 - Number(of.pct || 0) / 100))}</b> بدل {SAR(p.price)}</div> : null; })()}
        </form>
        <div className="card"><h2>العروض الفعّالة</h2>
          {offers.length ? <div className="tbl"><table><thead><tr><th>المنتج</th><th>الخصم</th><th>السعر الجديد</th><th>الوصف</th><th>ينتهي</th><th /></tr></thead><tbody>
            {offers.map((o) => <tr key={o.id}><td>{o.products?.name}</td><td><span className="pill p-bad">-{num(o.discount_pct)}٪</span></td>
              <td>{o.products ? SAR(Number(o.products.price) * (1 - o.discount_pct / 100)) : "—"}</td><td className="muted">{o.reason ?? "—"}</td>
              <td>{day(o.ends_at)} <span className="muted">({num(left(o.ends_at))} يوم)</span></td>
              <td><button className="btn sm ghost" disabled={busy} onClick={() => endOffer(o.id)}>إيقاف</button></td></tr>)}
          </tbody></table></div> : <p className="muted">لا عروض فعّالة. أضف عرضًا ليظهر في قسم «العروض» بصفحة البقالة.</p>}
        </div>
      </>) : (<>
        <form className="card list" onSubmit={addCoupon}><h2>قسيمة جديدة</h2>
          <div className="form">
            <div className="field"><label htmlFor="cc">الرمز</label><input id="cc" required dir="ltr" placeholder="WELCOME10" value={cf.code} maxLength={20}
              onChange={(e) => setCf({ ...cf, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") })} /></div>
            <div className="field"><label htmlFor="ct">العنوان للعميل (اختياري)</label><input id="ct" placeholder="خصم لأول طلب" value={cf.title} onChange={(e) => setCf({ ...cf, title: e.target.value })} /></div>
            <div className="field"><label htmlFor="ck">النوع</label><select id="ck" value={cf.kind} onChange={(e) => setCf({ ...cf, kind: e.target.value })}>
              <option value="pct">نسبة مئوية</option><option value="amount">مبلغ ثابت</option></select></div>
            <div className="field"><label htmlFor="cv">{cf.kind === "pct" ? "النسبة ٪" : "المبلغ (ر.س)"}</label><input id="cv" type="number" min={1} max={cf.kind === "pct" ? 90 : undefined} step="0.01" required value={cf.value} onChange={(e) => setCf({ ...cf, value: e.target.value })} /></div>
            {cf.kind === "pct" && <div className="field"><label htmlFor="cm">أقصى خصم (ر.س)</label><input id="cm" type="number" min={1} step="0.01" placeholder="بلا حد" value={cf.max_discount} onChange={(e) => setCf({ ...cf, max_discount: e.target.value })} /></div>}
            <div className="field"><label htmlFor="co">الحد الأدنى للطلب</label><input id="co" type="number" min={0} step="0.01" value={cf.min_order} onChange={(e) => setCf({ ...cf, min_order: e.target.value })} /></div>
            <div className="field"><label htmlFor="cu">عدد الاستخدامات الكلي</label><input id="cu" type="number" min={1} placeholder="بلا حد" value={cf.max_uses} onChange={(e) => setCf({ ...cf, max_uses: e.target.value })} /></div>
            <div className="field"><label htmlFor="cpc">لكل عميل</label><input id="cpc" type="number" min={1} value={cf.per_customer} onChange={(e) => setCf({ ...cf, per_customer: e.target.value })} /></div>
            <div className="field"><label htmlFor="cd">الصلاحية (أيام)</label><input id="cd" type="number" min={1} placeholder="بلا انتهاء" value={cf.days} onChange={(e) => setCf({ ...cf, days: e.target.value })} /></div>
            <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><input type="checkbox" checked={cf.is_public} onChange={(e) => setCf({ ...cf, is_public: e.target.checked })} /> تظهر للعملاء في صفحة البقالة</label>
            <button className="btn" disabled={busy}>إنشاء القسيمة</button>
          </div>
        </form>
        <div className="card"><h2>القسائم</h2>
          {coupons.length ? <div className="tbl"><table><thead><tr><th>الرمز</th><th>الخصم</th><th>الشروط</th><th>الاستخدام</th><th>ينتهي</th><th>الحالة</th><th /></tr></thead><tbody>
            {coupons.map((c) => { const [cls, t] = status(c); return <tr key={c.id}>
              <td><b dir="ltr">{c.code}</b>{c.title && <div className="muted" style={{ fontSize: 12 }}>{c.title}</div>}{!c.is_public && <div className="muted" style={{ fontSize: 11 }}>خاصة</div>}</td>
              <td>{c.kind === "pct" ? `${num(c.value)}٪${c.max_discount ? ` حتى ${SAR(c.max_discount)}` : ""}` : SAR(c.value)}</td>
              <td className="muted">{Number(c.min_order) ? `فوق ${SAR(c.min_order)}` : "بدون حد أدنى"} · {num(c.per_customer)} لكل عميل</td>
              <td>{num(c.used_count)}{c.max_uses ? ` / ${num(c.max_uses)}` : ""}</td>
              <td>{c.ends_at ? day(c.ends_at) : "—"}</td>
              <td><span className={`pill ${cls}`}>{t}</span></td>
              <td><button className="btn sm ghost" disabled={busy} onClick={() => toggle(c)}>{c.active ? "إيقاف" : "تفعيل"}</button></td></tr>; })}
          </tbody></table></div> : <p className="muted">لا قسائم بعد.</p>}
        </div>
      </>)}
    </div>
  );
}
