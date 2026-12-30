"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import Appearance from "@/components/Appearance";
import { ROLES } from "@/lib/format";

type S = Record<string, string | number | boolean | null>;
type Fld = [key: string, label: string, type: "text" | "tel" | "email" | "number" | "time" | "bool", hint?: string];
const TABS: { id: string; t: string; f: Fld[] }[] = [
  { id: "store", t: "بيانات المتجر", f: [["name", "اسم المتجر", "text"], ["phone", "جوال المتجر", "tel"], ["whatsapp", "واتساب للعملاء", "tel"], ["email", "بريد المتجر", "email"],
    ["address", "العنوان", "text"], ["district", "الحي", "text"], ["city", "المدينة", "text"], ["slug", "رابط المتجر (أحرف إنجليزية صغيرة وأرقام)", "text"]] },
  { id: "tax", t: "الضريبة والفوترة", f: [["vat_number", "الرقم الضريبي (15 رقمًا)", "text"], ["cr_number", "السجل التجاري", "text"],
    ["prices_include_vat", "الأسعار المدخلة شاملة ضريبة القيمة المضافة", "bool", "يُستخرج صافي السعر والضريبة تلقائيًا في الفاتورة"], ["receipt_footer", "نص أسفل الفاتورة", "text"]] },
  { id: "orders", t: "الطلبات والتوصيل", f: [["accepting_orders", "استقبال الطلبات الأونلاين", "bool"], ["open_time", "يفتح الساعة", "time"], ["close_time", "يغلق الساعة", "time"],
    ["prep_minutes", "وقت التجهيز المتوقع (دقيقة)", "number"], ["delivery_fee", "رسوم التوصيل (شاملة الضريبة)", "number"], ["min_order", "الحد الأدنى للطلب", "number"],
    ["delivery_radius_km", "نطاق التوصيل (كم)", "number"], ["pickup_enabled", "السماح بالاستلام من المتجر", "bool"]] },
  { id: "pay", t: "طرق الدفع", f: [["pay_cash", "نقدًا عند الاستلام", "bool"], ["pay_card", "مدى / بطاقة عند الاستلام", "bool"], ["pay_online", "الدفع الإلكتروني داخل التطبيق", "bool", "يتطلب تفعيل بوابة الدفع على المنصة"]] },
  { id: "app", t: "تطبيق العميل", f: [["popup_enabled", "نافذة العروض والقسائم عند فتح التطبيق", "bool", "تعرض قسائمك العامة وعروض اليوم أول ما يفتح العميل متجرك"],
    ["ai_recs", "اقتراحات حسب سلوك العميل", "bool", "منتجات مقترحة حسب مشترياته وتصفّحه والمنتجات التي تُشترى معًا"]] },
  { id: "stock", t: "المخزون والمشتريات", f: [["expiry_warn_days", "التنبيه قبل انتهاء الصلاحية (أيام)", "number"], ["low_stock_alerts", "تنبيه عند نزول المخزون عن حد الطلب", "bool"],
    ["auto_approve_limit", "اعتماد أوامر الشراء تلقائيًا حتى (ر.س)", "number"]] },
];
const ALL = TABS.flatMap((t) => t.f);

export default function SettingsClient({ s, canEdit, email, role }: { s: S; canEdit: boolean; email: string; role: string }) {
  const r = useRouter();
  const [tab, setTab] = useState("store");
  const [f, setF] = useState<S>(s);
  const [msg, setMsg] = useState<{ t: "err" | "ok"; m: string } | null>(null);
  const [origin, setOrigin] = useState("");
  const [pw, setPw] = useState({ a: "", b: "" });
  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => { const h = location.hash.slice(1); if (h) setTab(h); }, []);
  const shopUrl = `${origin}/shop/${s.slug}`;
  const go = (t: string) => { setTab(t); setMsg(null); history.replaceState(null, "", "#" + t); };

  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    const body: S = {};
    ALL.forEach(([k, , t]) => { body[k] = t === "bool" ? !!f[k] : t === "number" ? Number(f[k]) || 0 : (String(f[k] ?? "").trim() || null); });
    body.slug = String(f.slug ?? "").trim().toLowerCase(); body.lat = f.lat; body.lng = f.lng;
    if (!body.name) return setMsg({ t: "err", m: "اسم المتجر مطلوب" });
    if (body.vat_number && !/^3\d{13}3$/.test(String(body.vat_number))) return setMsg({ t: "err", m: "الرقم الضريبي 15 رقمًا يبدأ وينتهي بـ 3" });
    if (!body.pay_cash && !body.pay_card && !body.pay_online) return setMsg({ t: "err", m: "فعّل طريقة دفع واحدة على الأقل" });
    if (!!body.open_time !== !!body.close_time) return setMsg({ t: "err", m: "حدّد وقت الفتح والإغلاق معًا، أو اتركهما فارغين للعمل طوال اليوم" });
    const { error } = await supabaseBrowser().from("stores").update(body).eq("id", s.id as string);
    if (error) return setMsg({ t: "err", m: error.message.includes("slug") ? "الرابط مستخدم أو غير صالح" : error.message });
    setMsg({ t: "ok", m: "حُفظت الإعدادات" }); r.refresh();
  }
  function locate() {
    if (!navigator.geolocation) return setMsg({ t: "err", m: "المتصفح لا يدعم تحديد الموقع" });
    navigator.geolocation.getCurrentPosition((p) => setF({ ...f, lat: p.coords.latitude, lng: p.coords.longitude }),
      () => setMsg({ t: "err", m: "تعذّر تحديد الموقع. اسمح للمتصفح بالوصول إليه." }), { enableHighAccuracy: true });
  }
  async function changePw(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    if (pw.a.length < 8) return setMsg({ t: "err", m: "كلمة المرور 8 أحرف على الأقل" });
    if (pw.a !== pw.b) return setMsg({ t: "err", m: "كلمتا المرور غير متطابقتين" });
    const { error } = await supabaseBrowser().auth.updateUser({ password: pw.a });
    if (error) return setMsg({ t: "err", m: error.message }); setPw({ a: "", b: "" }); setMsg({ t: "ok", m: "تغيّرت كلمة المرور" });
  }
  async function signOut() { await supabaseBrowser().auth.signOut(); r.push("/login"); }

  const cur = TABS.find((t) => t.id === tab);
  return (<>
    <div className="head"><div><h1>الإعدادات</h1><div className="sub">كل إعدادات البقالة وحسابك في مكان واحد</div></div></div>
    <div className="seg scrollseg" role="tablist" aria-label="أقسام الإعدادات" style={{ marginBottom: 14 }}>
      {[...TABS.map((t) => [t.id, t.t]), ["look", "المظهر"], ["account", "الحساب والأمان"]].map(([id, t]) =>
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => go(id)}>{t}</button>)}
    </div>
    {msg && <div className={msg.t === "err" ? "err" : "okmsg"} role="status">{msg.m}</div>}
    {!canEdit && cur && <p className="muted">العرض فقط: التعديل للمالك والمدير.</p>}

    {cur && <form className="card" onSubmit={save}>
      <h2>{cur.t}</h2>
      <div className="form">
        {cur.f.filter(([, , t]) => t !== "bool").map(([k, l, t]) => <div className="field" key={k}><label htmlFor={k}>{l}</label>
          <input id={k} type={t} step={t === "number" ? "0.01" : undefined} dir={k === "slug" || t === "tel" || t === "email" || k.endsWith("number") ? "ltr" : undefined} disabled={!canEdit}
            value={t === "time" ? String(f[k] ?? "").slice(0, 5) : String(f[k] ?? "")} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
      </div>
      {cur.f.filter(([, , t]) => t === "bool").map(([k, l, , h]) =>
        <label className="row tgl" key={k}><span><span className="t">{l}</span>{h && <span className="s" style={{ display: "block" }}>{h}</span>}</span>
          <input type="checkbox" className="sw" disabled={!canEdit} checked={!!f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} /></label>)}
      {tab === "store" && <>
        <div className="row" style={{ marginTop: 12 }}>
          <div><div className="t">موقع المتجر</div><div className="s">{f.lat ? `${Number(f.lat).toFixed(5)}, ${Number(f.lng).toFixed(5)} — يُستخدم لحساب نطاق التوصيل` : "غير محدد: لن يُتحقق من نطاق التوصيل"}</div></div>
          <button type="button" className="btn ghost sm" disabled={!canEdit} onClick={locate}>استخدام موقعي الحالي</button></div>
        <div className="scan" style={{ marginTop: 12 }}><input readOnly value={shopUrl} dir="ltr" aria-label="رابط المتجر" />
          <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(shopUrl); setMsg({ t: "ok", m: "نُسخ الرابط" }); } catch {} }}>نسخ</button>
          <a className="btn ghost" href={`/shop/${s.slug}`} target="_blank" rel="noreferrer">فتح</a></div></>}
      {tab === "tax" && <div className="row" style={{ marginTop: 12 }}><div><div className="t">نسبة ضريبة القيمة المضافة</div><div className="s">{String(s.vat_rate)}٪ — الفواتير تحمل رمز QR وفق متطلبات هيئة الزكاة والضريبة والجمارك</div></div>
        <Link href="/analytics" className="btn ghost sm" prefetch={false}>تقرير الضريبة</Link></div>}
      {tab === "orders" && <p className="muted" style={{ fontSize: 12 }}>خارج أوقات العمل يظهر المتجر «مغلق» ولا تُقبل الطلبات. اترك الوقتين فارغين للعمل طوال اليوم.</p>}
      {tab === "app" && <p className="muted" style={{ fontSize: 12 }}>القسائم والعروض نفسها تُدار من <Link href="/promotions" prefetch={false}>العروض والقسائم</Link>.</p>}
      <button className="btn" style={{ marginTop: 12 }} disabled={!canEdit}>حفظ</button>
    </form>}

    {tab === "look" && <div className="card"><h2>المظهر والخط</h2>
      <p className="muted" style={{ marginTop: -6 }}>يُحفظ اختيارك على هذا الجهاز، ويسري على النظام ومتجر العملاء.</p><Appearance /></div>}

    {tab === "account" && <>
      <div className="card"><h2>حسابك</h2>
        <div className="row"><div><div className="t" dir="ltr" style={{ textAlign: "right" }}>{email}</div><div className="s">دورك في هذه البقالة: {ROLES[role] ?? role}</div></div>
          <button className="btn ghost sm" onClick={signOut}>تسجيل الخروج</button></div>
        <div className="row"><div><div className="t">الفريق والصلاحيات</div><div className="s">إضافة الكاشير والمدير وأمين المخزن والمندوب وتحديد أدوارهم</div></div>
          <Link href="/team" className="btn ghost sm" prefetch={false}>إدارة الفريق</Link></div>
        <div className="row"><div><div className="t">فرع جديد</div><div className="s">أنشئ بقالة أخرى تحت حسابك وانتقل بينها من القائمة</div></div>
          <Link href="/onboarding?new=1" className="btn ghost sm" prefetch={false}>إضافة فرع</Link></div></div>
      <form className="card" onSubmit={changePw}><h2>تغيير كلمة المرور</h2><div className="form">
        <div className="field"><label htmlFor="p1">كلمة المرور الجديدة</label><input id="p1" type="password" autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></div>
        <div className="field"><label htmlFor="p2">تأكيدها</label><input id="p2" type="password" autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></div>
        <button className="btn">تغيير</button></div></form>
    </>}
  </>);
}
