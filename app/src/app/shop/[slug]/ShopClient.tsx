"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { SAR, num } from "@/lib/format";
import ProductImage from "@/components/ProductImage";

type Store = { id: string; slug: string; name: string; phone: string | null; address: string | null; district?: string | null; city?: string | null; delivery_fee: number; min_order: number; radius_km: number; accepting_orders: boolean; has_location: boolean;
  open_time?: string | null; close_time?: string | null; is_open?: boolean; pickup_enabled?: boolean; pay_cash?: boolean; pay_card?: boolean; pay_online?: boolean; popup_enabled?: boolean; ai_recs?: boolean; prep_minutes?: number };
type Pk = { id: string; name: string; units: number; price: number; original_price: number };
type P = { id: string; name: string; category: string | null; unit: string; image_url: string | null; price: number; original_price: number; available: number; packs: Pk[] };
type O = { key: string; pack_id: string | null; label: string; units: number; price: number; original_price: number };
type Cp = { code: string; title: string | null; kind: "pct" | "amount"; value: number; max_discount: number | null; min_order: number; ends_at: string | null };
const optsOf = (p: P): O[] => [
  { key: `${p.id}|s`, pack_id: null, label: "حبة واحدة", units: 1, price: Number(p.price), original_price: Number(p.original_price) },
  ...(p.packs ?? []).map((k) => ({ key: `${p.id}|${k.id}`, pack_id: k.id, label: k.name, units: Number(k.units), price: Number(k.price), original_price: Number(k.original_price) })),
];
type Rec = { id: string; name: string; price: number; original_price: number; available: number; reason: string };
type Me = { name: string; phone: string | null; address: string | null; lat: number | null; lng: number | null } | null;
const pct = (o: { price: number; original_price: number }) => Math.round((1 - o.price / o.original_price) * 100);
const cpText = (c: Cp) => (c.kind === "pct" ? `خصم ${num(c.value)}٪` : `خصم ${SAR(c.value)}`) + (Number(c.min_order) ? ` للطلبات فوق ${SAR(c.min_order)}` : "");
const OFFERS = "__offers", FAVS = "__favs";

export default function ShopClient({ store, products, coupons, loggedIn, me, onlinePay }: { store: Store; products: P[]; coupons: Cp[]; loggedIn: boolean; me: Me; onlinePay: boolean }) {
  const r = useRouter();
  const key = `cart:${store.slug}`;
  const [cart, setCart] = useState<Record<string, number>>({});
  const [q, setQ] = useState("");
  const [checkout, setCheckout] = useState(false);
  const [f, setF] = useState({ name: me?.name ?? "", phone: me?.phone ?? "", address: me?.address ?? "", notes: "", fulfillment: "delivery", payment: "cash" });
  const [loc, setLoc] = useState<{ lat: number; lng: number } | null>(me?.lat ? { lat: me.lat, lng: me.lng! } : null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [recs, setRecs] = useState<Rec[]>([]);
  const [view, setView] = useState<"all" | "single" | "packs">("all");
  const [sheet, setSheet] = useState<{ p: P; key: string; n: number } | null>(null);
  const [tab, setTab] = useState("");
  const [code, setCode] = useState(""); const [cp, setCp] = useState<{ code: string; discount: number } | null>(null); const [cpMsg, setCpMsg] = useState("");
  const sheetRef = useRef<HTMLDivElement>(null);
  const open = store.accepting_orders && store.is_open !== false;
  const hhmm = (t?: string | null) => (t ? t.slice(0, 5) : "");
  const pays = ([...(onlinePay && store.pay_online !== false ? [["online", "ادفع الآن", "مدى، Apple Pay، بطاقة"]] : []), ...(store.pay_cash !== false ? [["cash", "نقدًا عند الاستلام", ""]] : []),
    ...(store.pay_card !== false ? [["card", "مدى عند الاستلام", "جهاز الشبكة مع المندوب"]] : [])] as string[][]);
  useEffect(() => { if (pays.length && !pays.some(([k]) => k === f.payment)) setF((x) => ({ ...x, payment: pays[0][0] })); }, [pays.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // المفضلة: على الجهاز، وتُزامَن مع الحساب عند تسجيل الدخول
  const [favs, setFavs] = useState<Set<string>>(new Set());
  useEffect(() => { let local: string[] = []; try { local = JSON.parse(localStorage.getItem(`fav:${store.slug}`) || "[]"); } catch {}
    setFavs(new Set(local));
    if (!loggedIn) return;
    const ids = products.map((p) => p.id); const sb = supabaseBrowser();
    sb.from("favorites").select("product_id").in("product_id", ids).then(({ data }) => {
      const remote = (data ?? []).map((x) => x.product_id as string); const miss = local.filter((x) => !remote.includes(x));
      if (miss.length) sb.from("favorites").upsert(miss.map((product_id) => ({ product_id })), { ignoreDuplicates: true }).then(() => {});
      const all = new Set([...local, ...remote]); setFavs(all); try { localStorage.setItem(`fav:${store.slug}`, JSON.stringify([...all])); } catch {}
    });
  }, [store.slug, loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleFav = (id: string) => setFavs((f) => { const n = new Set(f); const on = !n.has(id); if (on) n.add(id); else n.delete(id);
    try { localStorage.setItem(`fav:${store.slug}`, JSON.stringify([...n])); } catch {}
    if (loggedIn) { const t = supabaseBrowser().from("favorites"); (on ? t.insert({ product_id: id }) : t.delete().eq("product_id", id)).then(() => {}); }
    const p = products.find((x) => x.id === id); if (on && p) learn(p, 4); return n; });
  // سلوك العميل محليًا: الأقسام والمنتجات التي يشاهدها ويضيفها
  const [beh, setBeh] = useState<Record<string, number>>({});
  const [welcome, setWelcome] = useState(false);
  useEffect(() => { try { setBeh(JSON.parse(localStorage.getItem(`beh:${store.slug}`) || "{}")); } catch {} }, [store.slug]);
  const learn = (p: P, w: number) => setBeh((b) => { const n = { ...b, ["c:" + (p.category || "")]: (b["c:" + (p.category || "")] ?? 0) + w, ["p:" + p.id]: (b["p:" + p.id] ?? 0) + w };
    try { localStorage.setItem(`beh:${store.slug}`, JSON.stringify(n)); } catch {} return n; });

  useEffect(() => { try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}") as Record<string, number>;
    setCart(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.includes("|") ? k : `${k}|s`, v])));
  } catch {} }, [key]);
  const cartKey = Array.from(new Set(Object.keys(cart).map((k) => k.split("|")[0]))).sort().join(",");
  useEffect(() => {
    const t = setTimeout(() => {
      supabaseBrowser().rpc("shop_recommendations", { p_slug: store.slug, p_cart: cartKey ? cartKey.split(",") : [] }).then(({ data }) => setRecs(data ?? []));
    }, 400);
    return () => clearTimeout(t);
  }, [cartKey, store.slug]);
  const save = (c: Record<string, number>) => { setCart(c); try { localStorage.setItem(key, JSON.stringify(c)); } catch {} };
  const allOpts = useMemo(() => Object.fromEntries(products.flatMap((p) => optsOf(p).map((o) => [o.key, { p, o }]))), [products]);
  const usedUnits = (pid: string, except: string) => Object.entries(cart).reduce((a, [k, n]) => k.startsWith(pid + "|") && k !== except ? a + n * (allOpts[k]?.o.units ?? 1) : a, 0);
  const room = (p: P, o: O) => Math.max(0, Math.floor((p.available - usedUnits(p.id, o.key)) / o.units));
  const setQty = (p: P, o: O, n: number) => { const c = { ...cart }; const v = Math.min(room(p, o), Math.max(0, n)); if (v) c[o.key] = v; else delete c[o.key]; save(c); };
  const add = (p: P, o: O, d: number) => { if (d > 0) learn(p, 3); setQty(p, o, (cart[o.key] ?? 0) + d); };

  const shown = products.filter((p) => (!q || p.name.includes(q)) && (view !== "packs" || (p.packs ?? []).length > 0));
  const favList = shown.filter((p) => favs.has(p.id));
  const offers = shown.filter((p) => optsOf(p).some((o) => o.price < o.original_price));
  const groups = useMemo(() => {
    const m = new Map<string, P[]>();
    shown.forEach((p) => { const c = p.category || "أخرى"; m.set(c, [...(m.get(c) ?? []), p]); });
    return Array.from(m.entries());
  }, [shown]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => { supabaseBrowser().rpc("log_shop_search", { p_slug: store.slug, p_term: q, p_results: shown.length }).then(() => {}); }, 1200);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  // تتبع القسم الظاهر لتمييز تبويبه
  useEffect(() => {
    if (checkout) return;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-sec]"));
    const io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (v) setTab(v.target.getAttribute("data-sec")!); },
      { rootMargin: "-130px 0px -60% 0px" });
    els.forEach((e) => io.observe(e)); return () => io.disconnect();
  }, [groups, checkout, offers.length]);
  const jump = (id: string) => { setTab(id); document.querySelector(`[data-sec="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  const byId = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products]);
  const forYou = useMemo<Rec[]>(() => {
    if (store.ai_recs === false) return [];
    const inCart = new Set(Object.keys(cart).map((k) => k.split("|")[0]));
    const mine = products.filter((p) => p.available > 0 && !inCart.has(p.id)).map((p) => {
      const c = beh["c:" + (p.category || "")] ?? 0, pp = beh["p:" + p.id] ?? 0, off = Number(p.price) < Number(p.original_price);
      return { p, sc: c + pp * 0.6 + (off ? 3 : 0), why: pp >= 5 ? "تشتريه كثيرًا" : c >= 4 ? `لأنك تهتم بـ${p.category}` : off ? `عرض -${pct(p)}٪` : "" };
    }).filter((x) => x.sc >= 3).sort((a, b) => b.sc - a.sc).slice(0, 8)
      .map(({ p, why }) => ({ id: p.id, name: p.name, price: Number(p.price), original_price: Number(p.original_price), available: p.available, reason: why }));
    const seen = new Set(mine.map((x) => x.id));
    const out = [...mine, ...recs.filter((x) => !seen.has(x.id))];
    // عميل جديد بلا سلوك: منتج من كل قسم لبدء التعرّف على اهتماماته
    if (out.length < 4) { const cats = new Set<string>(); products.forEach((p) => { const c = p.category || ""; if (p.available > 0 && !inCart.has(p.id) && !cats.has(c) && !out.some((x) => x.id === p.id)) { cats.add(c);
      out.push({ id: p.id, name: p.name, price: Number(p.price), original_price: Number(p.original_price), available: p.available, reason: `من قسم ${c || "منتجات أخرى"}` }); } }); }
    return out.slice(0, 12);
  }, [products, beh, recs, cart, store.ai_recs]);
  useEffect(() => {
    if (store.popup_enabled === false) return;
    try { if (sessionStorage.getItem(`welcome:${store.slug}`)) return; sessionStorage.setItem(`welcome:${store.slug}`, "1"); } catch {}
    const t = setTimeout(() => setWelcome(true), 500); return () => clearTimeout(t);
  }, [store.slug, store.popup_enabled]);
  const lines = Object.entries(cart).filter(([k]) => allOpts[k]).map(([k, n]) => ({ ...allOpts[k], q: n }));
  const itemsTotal = lines.reduce((a, l) => a + l.o.price * l.q, 0);
  const fee = f.fulfillment === "delivery" ? Number(store.delivery_fee) : 0;
  const count = lines.reduce((a, l) => a + l.q, 0);
  const belowMin = itemsTotal < Number(store.min_order);
  const disc = cp ? Math.min(cp.discount, itemsTotal) : 0;
  const grand = Math.max(0, itemsTotal + fee - disc);
  const inCart = (pid: string) => lines.filter((l) => l.p.id === pid).reduce((a, l) => a + l.q, 0);

  async function applyCoupon(c = code) {
    const v = c.trim().toUpperCase(); if (!v) return;
    setCode(v); setCpMsg("");
    const { data, error } = await supabaseBrowser().rpc("check_coupon", { p_slug: store.slug, p_code: v, p_subtotal: itemsTotal });
    if (error || !data?.ok) { setCp(null); setCpMsg(data?.msg ?? error?.message ?? "القسيمة غير صالحة"); return; }
    setCp({ code: data.code, discount: Number(data.discount) }); setCpMsg(`طُبّقت القسيمة ${data.code}`);
  }
  // إعادة احتساب الخصم عند تغيّر السلة
  useEffect(() => { if (!cp) return; const t = setTimeout(() => applyCoupon(cp.code), 400); return () => clearTimeout(t); }, [itemsTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  // ورقة اختيار العبوة: إغلاق بـ Escape وحبس التركيز
  useEffect(() => {
    if (!sheet) return;
    const prev = document.activeElement as HTMLElement | null;
    sheetRef.current?.querySelector<HTMLElement>("button")?.focus();
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSheet(null);
      if (e.key === "Tab" && sheetRef.current) {
        const b = Array.from(sheetRef.current.querySelectorAll<HTMLElement>("button:not([disabled])")); if (!b.length) return;
        if (e.shiftKey && document.activeElement === b[0]) { e.preventDefault(); b[b.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === b[b.length - 1]) { e.preventDefault(); b[0].focus(); }
      }
    };
    document.addEventListener("keydown", on); document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", on); document.body.style.overflow = ""; prev?.focus(); };
  }, [!!sheet]); // eslint-disable-line react-hooks/exhaustive-deps

  const openP = (p: P) => {
    const opts = optsOf(p).filter((o) => view !== "packs" || o.units > 1);
    const first = opts.find((o) => cart[o.key]) ?? opts.find((o) => room(p, o) > 0) ?? opts[0];
    learn(p, 1); setSheet({ p, key: first.key, n: Math.max(1, cart[first.key] ?? 1) });
  };
  const quick = (p: P) => { if (view === "single" || !(p.packs ?? []).length) add(p, optsOf(p)[0], 1); else openP(p); };

  function locate() {
    if (!navigator.geolocation) return setErr("المتصفح لا يدعم تحديد الموقع");
    navigator.geolocation.getCurrentPosition((p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setErr("تعذّر تحديد موقعك. اكتب العنوان بالتفصيل."), { enableHighAccuracy: true });
  }
  async function place(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const { data, error } = await supabaseBrowser().rpc("place_order", {
      p_slug: store.slug, p_items: lines.map((l) => ({ product_id: l.p.id, qty: l.q, pack_id: l.o.pack_id })), p_fulfillment: f.fulfillment, p_payment: f.payment,
      p_name: f.name, p_phone: f.phone, p_address: f.fulfillment === "delivery" ? f.address : null,
      p_lat: f.fulfillment === "delivery" ? loc?.lat ?? null : null, p_lng: f.fulfillment === "delivery" ? loc?.lng ?? null : null, p_notes: f.notes || null,
      p_coupon: cp?.code ?? null,
    });
    if (error) { setBusy(false); return setErr(error.message); }
    save({});
    if (f.payment === "online") {
      const res = await fetch("/api/pay/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: data, slug: store.slug }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.url) { window.location.href = j.url; return; }
    }
    setBusy(false); r.push(`/shop/${store.slug}/orders/${data}`);
  }

  const row = (p: P) => {
    const opts = optsOf(p); const o = view === "packs" ? opts[opts.length - 1] : opts[0];
    const n = inCart(p.id); const single = view === "single" || opts.length === 1; const sn = cart[opts[0].key] ?? 0;
    const can = room(p, opts[0]) > sn; const fav = favs.has(p.id);
    return (
      <div className="k-card" key={p.id}>
        <button className={`k-fav ${fav ? "on" : ""}`} aria-pressed={fav} aria-label={fav ? `إزالة ${p.name} من المفضلة` : `أضف ${p.name} للمفضلة`} onClick={() => toggleFav(p.id)}>
          <svg viewBox="0 0 24 24" aria-hidden><path d="M12 21s-7.5-4.6-9.5-9.2C1.2 8.6 3.3 5 6.8 5c2 0 3.6 1.1 4.2 2.4C11.6 6.1 13.2 5 15.2 5c3.5 0 5.6 3.6 4.3 6.8C19.5 16.4 12 21 12 21z" /></svg></button>
        <button className="k-cimg" onClick={() => openP(p)} aria-label={`تفاصيل ${p.name}`}>
          <ProductImage src={p.image_url} name={p.name} category={p.category} />
          {o.price < o.original_price && <span className="k-off k-offtag">-{num(pct(o))}٪</span>}
        </button>
        <b className="k-cname">{p.name}</b>
        <small className="k-csub">{o.units > 1 ? `${o.label} · ${SAR(o.price / o.units)} للحبة` : opts.length > 1 ? `حبة · ${opts.slice(1).map((x) => x.label).join(" · ")}` : p.unit || "حبة"}{p.available <= 5 && p.available > 0 ? ` · متبقٍ ${num(p.available)}` : ""}</small>
        <div className="k-price"><b>{SAR(o.price)}</b>{o.price < o.original_price && <s>{SAR(o.original_price)}</s>}</div>
        {p.available < 1 ? <div className="k-cact out">نفد المخزون</div>
          : single && sn ? <div className="k-cact k-cstep" role="group" aria-label={`كمية ${p.name}`}>
              <button onClick={() => add(p, opts[0], -1)} aria-label={`إنقاص ${p.name}`}>{sn === 1 ? "🗑" : "−"}</button><b aria-live="polite">{num(sn)}</b>
              <button onClick={() => add(p, opts[0], 1)} disabled={!can} aria-label={`زيادة ${p.name}`}>+</button></div>
          : <button className={`k-cact k-cart ${n ? "n" : ""}`} disabled={!open} onClick={() => quick(p)} aria-label={n ? `${p.name}: ${num(n)} في السلة، تعديل` : `أضف ${p.name} للسلة`}>
              <svg viewBox="0 0 24 24" aria-hidden><path d="M3 4h2l2.4 10.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 1.9-1.4L21 8H6.2" /><circle cx="10" cy="20" r="1.4" /><circle cx="17" cy="20" r="1.4" /></svg>
              {n ? `${num(n)} في السلة` : single ? "أضف" : "اختر العبوة"}</button>}
      </div>);
  };

  if (checkout) return (
    <div className="k-page">
      <div className="k-bar"><button className="k-ib" onClick={() => setCheckout(false)} aria-label="رجوع">→</button><b>السلة · {store.name}</b></div>
      <form className="k-sec" onSubmit={place}>
        {!lines.length && <div className="k-box"><b>سلتك فارغة</b><button type="button" className="btn" onClick={() => setCheckout(false)}>تسوّق الآن</button></div>}
        {lines.length > 0 && <>
          <div className="k-seg" role="group" aria-label="طريقة الاستلام">
            {([["delivery", "توصيل"], ["pickup", "استلام من البقالة"]] as const).filter(([k]) => k === "delivery" || store.pickup_enabled !== false).map(([k, t]) =>
              <button type="button" key={k} className={f.fulfillment === k ? "on" : ""} aria-pressed={f.fulfillment === k} onClick={() => setF({ ...f, fulfillment: k })}>{t}</button>)}
          </div>
          <div className="k-box"><h2>المنتجات ({num(count)})</h2>
            {lines.map((l) => <div className="thumb" key={l.o.key} style={{ justifyContent: "space-between" }}>
              <div className="thumb"><ProductImage src={l.p.image_url} name={l.p.name} category={l.p.category} size={52} />
                <div><div style={{ fontWeight: 700, fontSize: 13.5 }}>{l.p.name}</div><div className="muted" style={{ fontSize: 12 }}>{l.o.units > 1 ? `${l.o.label} · ` : ""}{SAR(l.o.price * l.q)}</div></div></div>
              <div className="k-step" style={{ position: "static" }} role="group" aria-label={`كمية ${l.p.name}`}>
                <button type="button" onClick={() => add(l.p, l.o, -1)} aria-label={`إنقاص ${l.p.name}`}>−</button><b aria-live="polite">{num(l.q)}</b>
                <button type="button" onClick={() => add(l.p, l.o, 1)} disabled={room(l.p, l.o) <= l.q} aria-label={`زيادة ${l.p.name}`}>+</button></div>
            </div>)}
            <button type="button" className="k-link" style={{ alignSelf: "flex-start" }} onClick={() => setCheckout(false)}>+ أضف منتجات</button>
          </div>
          {store.ai_recs !== false && recs.length > 0 && <div className="k-box"><h2>قد يعجبك أيضًا</h2><div className="k-hs">{recs.map((x) => { const p = byId[x.id]; if (!p) return null; const o = optsOf(p)[0]; return (
            <div className="k-mini" key={x.id}><ProductImage src={p.image_url} name={p.name} category={p.category} /><b>{x.name}</b>
              <div className="k-price"><b style={{ fontSize: 13 }}>{SAR(x.price)}</b></div>
              <button type="button" className="btn sm ghost" disabled={room(p, o) <= (cart[o.key] ?? 0)} onClick={() => add(p, o, 1)}>{cart[o.key] ? `في السلة (${num(cart[o.key])})` : "أضف"}</button></div>); })}</div></div>}
          <div className="k-box"><h2>القسيمة</h2>
            <div className="k-coupon"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="أدخل رمز القسيمة" aria-label="رمز القسيمة" dir="ltr" />
              {cp ? <button type="button" className="btn ghost" onClick={() => { setCp(null); setCode(""); setCpMsg(""); }}>إزالة</button>
                : <button type="button" className="btn" onClick={() => applyCoupon()}>تطبيق</button>}</div>
            {cpMsg && <div className={cp ? "okmsg" : "err"} role="status">{cpMsg}</div>}
            {coupons.length > 0 && !cp && <div className="k-hs">{coupons.map((c) => <button type="button" key={c.code} className="k-vch" onClick={() => applyCoupon(c.code)}>{cpText(c)} <code>{c.code}</code></button>)}</div>}
          </div>
          {!loggedIn ? <div className="k-box"><b>سجّل الدخول لإتمام الطلب</b><span className="muted">سلتك محفوظة.</span><Link className="btn" href={`/login?next=/shop/${store.slug}`}>دخول أو إنشاء حساب</Link></div> : (<>
            <div className="k-box"><h2>{f.fulfillment === "delivery" ? "التوصيل إلى" : "بيانات الاستلام"}</h2>
              <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
                <div className="field"><label htmlFor="cn">الاسم</label><input id="cn" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                <div className="field"><label htmlFor="cp">الجوال</label><input id="cp" required type="tel" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div></div>
              {f.fulfillment === "delivery" && <>
                <div className="field"><label htmlFor="ca">العنوان (الحي، الشارع، رقم المنزل)</label><input id="ca" required value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
                <div className="thumb" style={{ justifyContent: "space-between", flexWrap: "wrap" }}><span className="muted" style={{ fontSize: 12.5 }}>{loc ? "✓ حُدّد موقعك على الخريطة" : "تحديد الموقع يساعد المندوب ويتحقق من نطاق التوصيل"}</span>
                  <button type="button" className="k-link" onClick={locate}>{loc ? "تحديث الموقع" : "تحديد موقعي"}</button></div></>}
              <div className="field"><label htmlFor="cno">ملاحظات</label><input id="cno" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="مثال: البوابة الخلفية" /></div>
            </div>
            <div className="k-box"><h2>طريقة الدفع</h2>
              {pays.map(([k, t, s]) =>
                <button type="button" key={k} className={`k-opt ${f.payment === k ? "on" : ""}`} aria-pressed={f.payment === k} onClick={() => setF({ ...f, payment: k })}>
                  <span className="rd" /><span className="tx"><b>{t}</b>{s && <small>{s}</small>}</span></button>)}
            </div>
          </>)}
          <div className="k-box k-sum"><h2>ملخص الطلب</h2>
            <div className="total"><span>المنتجات</span><span>{SAR(itemsTotal)}</span></div>
            <div className="total"><span>التوصيل</span><span>{fee ? SAR(fee) : "مجاني"}</span></div>
            {disc > 0 && <div className="total disc"><span>خصم القسيمة {cp?.code}</span><span>−{SAR(disc)}</span></div>}
            <div className="total big"><span>الإجمالي (شامل الضريبة)</span><span>{SAR(grand)}</span></div>
          </div>
          {err && <div className="err">{err}</div>}
          {belowMin && <div className="err">الحد الأدنى للطلب {SAR(store.min_order)}، أضف {SAR(Number(store.min_order) - itemsTotal)}</div>}
          {loggedIn && <div className="k-pay"><button className="btn" disabled={busy || !lines.length || belowMin || !open}>
            {busy ? "جارٍ الإرسال..." : f.payment === "online" ? `ادفع ${SAR(grand)}` : `تأكيد الطلب · ${SAR(grand)}`}</button></div>}
        </>}
      </form>
    </div>);

  const imgs = products.filter((p) => p.image_url).slice(0, 4);
  return (
    <div className="k-page">
      <div className="k-bar"><Link className="k-ib" href="/stores" aria-label="كل البقالات">→</Link><b>{store.name}</b>
        {loggedIn ? <Link className="k-link" href={`/shop/${store.slug}/orders`}>طلباتي</Link> : <Link className="k-link" href={`/login?next=/shop/${store.slug}`}>دخول</Link>}</div>
      {imgs.length >= 2 ? <div className="k-cover" aria-hidden>{imgs.map((p) => <ProductImage key={p.id} src={p.image_url} name={p.name} category={p.category} />)}</div>
        : <div className="k-cover ph" aria-hidden><span>{store.name.replace(/^بقالة\s*(ال)?/, "").slice(0, 1)}</span></div>}
      <div className="k-info">
        <h1>{store.name}</h1>
        <div className="k-meta"><span>{[store.district && "حي " + store.district, store.city].filter(Boolean).join("، ") || store.address || ""}</span>
          <span className={`pill ${open ? "p-ok" : "p-bad"}`}>{open ? "مفتوح" : "مغلق الآن"}</span>{store.open_time && <span className="muted">{hhmm(store.open_time)} - {hhmm(store.close_time)}</span>}</div>
        <div className="k-row3">
          <div><b>{Number(store.delivery_fee) ? SAR(store.delivery_fee) : "مجاني"}</b><small>التوصيل</small></div>
          <div><b>{Number(store.min_order) ? SAR(store.min_order) : "بدون"}</b><small>الحد الأدنى</small></div>
          <div><b>{num(store.radius_km)} كم</b><small>نطاق التوصيل</small></div>
        </div>
      </div>
      {!open && <div className="k-sec"><div className="err">{store.accepting_orders && store.open_time ? `البقالة مغلقة الآن، تستقبل الطلبات من ${hhmm(store.open_time)} إلى ${hhmm(store.close_time)}.` : "البقالة لا تستقبل طلبات الآن."}</div></div>}
      {coupons.length > 0 && <div className="k-sec"><div className="k-hs">{coupons.map((c) =>
        <button key={c.code} className={`k-vch ${cp?.code === c.code ? "on" : ""}`} onClick={() => { setCode(c.code); setCp(null); setCpMsg(""); applyCoupon(c.code); }}>
          {cp?.code === c.code ? "✓ " : "🎟 "}{c.title || cpText(c)} <code>{c.code}</code></button>)}</div></div>}
      <div className="k-tools">
        <div className="k-search"><span>⌕</span><input placeholder={`ابحث في ${store.name}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث" /></div>
        <div className="k-fchips" role="group" aria-label="نوع العبوة">{([["all", "الكل"], ["single", "بالحبة"], ["packs", "عائلي وجملة"]] as const).map(([k, t]) =>
          <button key={k} className={view === k ? "on" : ""} aria-pressed={view === k} onClick={() => setView(k)}>{t}</button>)}</div>
      </div>
      {forYou.length > 0 && !q && view === "all" && <div className="k-sec"><h2>مقترح لك</h2><div className="k-hs">{forYou.map((x) => { const p = byId[x.id]; if (!p) return null; const o = optsOf(p)[0]; const n = cart[o.key] ?? 0; return (
        <div className="k-mini" key={x.id}><div className="k-pic" style={{ width: "100%" }}><ProductImage src={p.image_url} name={p.name} category={p.category} />
          <button className={`k-plus ${n ? "n" : ""}`} disabled={!open || room(p, o) <= n} onClick={() => add(p, o, 1)} aria-label={`أضف ${p.name}`}>{n ? num(n) : "+"}</button></div>
          <b>{x.name}</b><div className="k-price"><b style={{ fontSize: 13 }}>{SAR(x.price)}</b></div><small className="muted" style={{ fontSize: 11 }}>{x.reason}</small></div>); })}</div></div>}
      <nav className="k-tabs" aria-label="الأقسام" style={{ marginTop: 14 }}>
        {favList.length > 0 && <button className={tab === FAVS ? "on" : ""} onClick={() => jump(FAVS)}>♥ المفضلة</button>}
        {offers.length > 0 && <button className={tab === OFFERS ? "on" : ""} onClick={() => jump(OFFERS)}>العروض</button>}
        {groups.map(([c]) => <button key={c} className={tab === c ? "on" : ""} onClick={() => jump(c)}>{c}</button>)}
      </nav>
      <div className="k-menu">
        {favList.length > 0 && <><h3 data-sec={FAVS}>المفضلة</h3><div className="k-grid">{favList.map(row)}</div></>}
        {offers.length > 0 && <><h3 data-sec={OFFERS}>العروض</h3><div className="k-grid">{offers.map(row)}</div></>}
        {groups.map(([c, ps]) => <div key={c}><h3 data-sec={c}>{c}</h3><div className="k-grid">{ps.map(row)}</div></div>)}
        {shown.length === 0 && <p className="muted">لا منتجات مطابقة.</p>}
      </div>
      {count > 0 && <div className="k-cartbar"><button onClick={() => { setCheckout(true); window.scrollTo(0, 0); }}>
        <i>{num(count)}</i><span>عرض السلة</span><b>{SAR(itemsTotal)}</b></button></div>}

      {sheet && (() => {
        const p = sheet.p; const opts = optsOf(p).filter((o) => view !== "packs" || o.units > 1);
        const o = opts.find((x) => x.key === sheet.key) ?? opts[0]; const max = room(p, o); const n = Math.min(sheet.n, Math.max(1, max));
        return (
          <div className="k-sheet" onClick={() => setSheet(null)}>
            <div className="pn" ref={sheetRef} role="dialog" aria-modal="true" aria-label={p.name} onClick={(e) => e.stopPropagation()}>
              <div className="grab" />
              <div className="thumb"><ProductImage src={p.image_url} name={p.name} category={p.category} size={84} />
                <div><b style={{ fontSize: 16 }}>{p.name}</b><div className="muted" style={{ fontSize: 12.5 }}>اختر العبوة · مطلوب 1</div></div></div>
              <div className="list" role="radiogroup" aria-label="العبوة">{opts.map((x) => { const sv = x.units > 1 ? (Number(p.price) - x.price / x.units) * x.units : 0; const left = room(p, x); return (
                <button key={x.key} role="radio" aria-checked={x.key === o.key} disabled={left < 1} className={`k-opt ${x.key === o.key ? "on" : ""}`}
                  onClick={() => setSheet({ ...sheet, key: x.key, n: Math.max(1, cart[x.key] ?? 1) })}>
                  <span className="rd" /><span className="tx"><b>{x.label}</b><small>{x.units > 1 ? `${num(x.units)} حبات · ${SAR(x.price / x.units)} للحبة` : p.unit || "حبة"}{left < 1 ? " · غير متوفر" : ""}</small></span>
                  <span style={{ textAlign: "end" }}><b>{SAR(x.price)}</b>{sv > 0.05 && <small className="save" style={{ display: "block", marginTop: 3 }}>وفّر {SAR(sv)}</small>}</span>
                </button>); })}</div>
              <div className="k-foot">
                <div className="k-step" role="group" aria-label="الكمية"><button onClick={() => setSheet({ ...sheet, key: o.key, n: Math.max(1, n - 1) })} aria-label="إنقاص" disabled={n <= 1}>−</button>
                  <b aria-live="polite">{num(n)}</b><button onClick={() => setSheet({ ...sheet, key: o.key, n: n + 1 })} disabled={n >= max} aria-label="زيادة">+</button></div>
                <button className="btn" disabled={max < 1 || !open} onClick={() => { setQty(p, o, n); setSheet(null); }}>
                  {cart[o.key] ? "تحديث السلة" : "أضف للسلة"} · {SAR(o.price * n)}</button>
              </div>
            </div>
          </div>);
      })()}
      {welcome && (() => { const deals = products.filter((p) => p.available > 0 && optsOf(p).some((o) => o.price < o.original_price)).slice(0, 10);
        if (!coupons.length && !deals.length && !forYou.length) return null;
        const Mini = ({ p, why }: { p: P; why?: string }) => { const o = optsOf(p)[0]; const n = cart[o.key] ?? 0; return (
          <div className="k-mini"><div className="k-pic" style={{ width: "100%" }}><ProductImage src={p.image_url} name={p.name} category={p.category} />
            <button className={`k-plus ${n ? "n" : ""}`} disabled={!open || room(p, o) <= n} onClick={() => add(p, o, 1)} aria-label={`أضف ${p.name}`}>{n ? num(n) : "+"}</button></div>
            <b>{p.name}</b><div className="k-price"><b style={{ fontSize: 13 }}>{SAR(o.price)}</b>{o.price < o.original_price && <s>{SAR(o.original_price)}</s>}</div>{why && <small className="muted" style={{ fontSize: 11 }}>{why}</small>}</div>); };
        return (<div className="k-sheet" onClick={() => setWelcome(false)} onKeyDown={(e) => e.key === "Escape" && setWelcome(false)}>
          <div className="pn k-welcome" role="dialog" aria-modal="true" aria-labelledby="wT" onClick={(e) => e.stopPropagation()}>
            <div className="grab" /><h2 id="wT">أهلًا بك في {store.name} 👋</h2>
            {coupons.length > 0 && <><h3>قسائم لك</h3><div className="k-wcps">{coupons.map((c) =>
              <button key={c.code} className={`k-wcp ${cp?.code === c.code ? "on" : ""}`} onClick={() => { setCode(c.code); setCp(null); setCpMsg(""); applyCoupon(c.code); }}>
                <b>{c.title || cpText(c)}</b><small>{cpText(c)}</small><code dir="ltr">{c.code}</code></button>)}</div></>}
            {deals.length > 0 && <><h3>عروض اليوم</h3><div className="k-hs">{deals.map((p) => <Mini key={p.id} p={p} />)}</div></>}
            {forYou.length > 0 && <><h3>مقترح لك</h3><div className="k-hs">{forYou.slice(0, 8).map((x) => byId[x.id] && <Mini key={x.id} p={byId[x.id]} why={x.reason} />)}</div></>}
            <button className="btn" style={{ width: "100%", marginTop: 14 }} autoFocus onClick={() => setWelcome(false)}>ابدأ التسوق</button>
          </div></div>); })()}
    </div>
  );
}
