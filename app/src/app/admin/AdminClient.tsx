"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { SAR, num, ROLES } from "@/lib/format";

export type A = { id: string; name: string; slug: string; district: string | null; city: string | null; is_active: boolean; accepting_orders: boolean;
  created_at: string; owner_email: string | null; owner_phone: string | null; members: number; products: number; sales_30d: number; invoices_30d: number;
  orders_30d: number; online_30d: number; last_activity: string | null; review_status: "pending" | "approved" | "rejected"; review_note: string | null; plan: string;
  vat_number: string | null; cr_number: string | null };
export type U = { id: string; email: string | null; phone: string | null; created_at: string; last_sign_in_at: string | null; is_admin: boolean; suspended: boolean;
  roles: { store: string; role: string }[]; customer_of: number };
export type Plan = { id: string; name: string; monthly_fee: number; commission_pct: number; features: string[] };

const date = (d: string | null) => d ? new Date(d).toLocaleDateString("ar-SA", { day: "numeric", month: "short", year: "numeric" }) : "—";
const REV: Record<string, [string, string]> = { pending: ["قيد المراجعة", "p-warn"], approved: ["معتمدة", "p-ok"], rejected: ["مرفوضة", "p-bad"] };

export default function AdminClient({ rows, users, plans, me }: { rows: A[]; users: U[]; plans: Plan[]; me: string }) {
  const r = useRouter();
  const [tab, setTab] = useState<"stores" | "join" | "users" | "plans">(rows.some((s) => s.review_status === "pending") ? "join" : "stores");
  const [q, setQ] = useState(""); const [f, setF] = useState<"all" | "on" | "off">("all");
  const [busy, setBusy] = useState(""); const [msg, setMsg] = useState<{ t: "err" | "ok"; m: string } | null>(null);
  const [det, setDet] = useState<A | null>(null);
  const [pf, setPf] = useState<Record<string, { fee: string; pct: string }>>(Object.fromEntries(plans.map((p) => [p.id, { fee: String(p.monthly_fee), pct: String(p.commission_pct) }])));
  const plan = (id: string) => plans.find((p) => p.id === id);
  const due = (s: A) => { const p = plan(s.plan); return p ? Number(p.monthly_fee) + (Number(s.online_30d) * Number(p.commission_pct)) / 100 : 0; };
  const pending = rows.filter((s) => s.review_status === "pending");
  const list = useMemo(() => rows.filter((s) => s.review_status !== "pending" && (f === "all" || (f === "on") === s.is_active)
    && (!q || [s.name, s.district, s.city, s.owner_email, s.slug].some((x) => x?.includes(q)))), [rows, q, f]);
  const ulist = useMemo(() => users.filter((u) => !q || [u.email, u.phone, ...u.roles.map((x) => x.store)].some((x) => x?.includes(q))), [users, q]);

  async function run(id: string, fn: () => PromiseLike<{ error: { message: string } | null }>, ok: string) {
    setBusy(id); setMsg(null); const { error } = await fn(); setBusy("");
    if (error) setMsg({ t: "err", m: error.message }); else { setMsg({ t: "ok", m: ok }); r.refresh(); }
  }
  const sb = () => supabaseBrowser();
  const toggle = (s: A) => { if (s.is_active && !confirm(`إيقاف «${s.name}»؟ ستختفي من دليل البقالات ولن تستقبل طلبات.`)) return;
    run(s.id, () => sb().rpc("admin_set_store_active", { p_store: s.id, p_active: !s.is_active }), s.is_active ? "أُوقفت البقالة" : "فُعّلت البقالة"); };
  const review = (s: A, ok: boolean) => { const note = ok ? "" : prompt("سبب الرفض (يظهر لصاحب البقالة)") ?? null; if (note === null) return;
    run(s.id, () => sb().rpc("admin_review_store", { p_store: s.id, p_approve: ok, p_note: note }), ok ? `اعتُمدت «${s.name}» وظهرت للعملاء` : "رُفض الطلب"); };
  const k = { stores: rows.length, active: rows.filter((s) => s.is_active).length, sales: rows.reduce((a, s) => a + Number(s.sales_30d), 0), rev: rows.reduce((a, s) => a + due(s), 0) };

  return (
    <div className="page-plain"><div className="wrap" style={{ padding: "24px 16px" }}>
      <div className="head"><div><h1>إدارة المنصة</h1><div className="sub">البقالات وطلبات الانضمام والحسابات والباقات</div></div>
        <div style={{ display: "flex", gap: 8 }}><Link href="/stores" className="btn ghost">دليل البقالات</Link><Link href="/" className="btn ghost">لوحة متجري</Link></div></div>
      <div className="grid g4">
        <div className="card kpi"><div className="l">البقالات</div><div className="v">{num(k.stores)}</div><span className="muted" style={{ fontSize: 12 }}>{num(k.active)} نشطة · {num(pending.length)} بانتظار المراجعة</span></div>
        <div className="card kpi"><div className="l">مبيعات نقاط البيع (30 يومًا)</div><div className="v">{SAR(k.sales)}</div></div>
        <div className="card kpi"><div className="l">إيراد المنصة المتوقع (الشهر)</div><div className="v">{SAR(k.rev)}</div><span className="muted" style={{ fontSize: 12 }}>اشتراكات + عمولة الطلبات المسلّمة</span></div>
        <div className="card kpi"><div className="l">الحسابات</div><div className="v">{num(users.length)}</div><span className="muted" style={{ fontSize: 12 }}>{num(users.filter((u) => u.suspended).length)} موقوف</span></div>
      </div>
      <div className="seg scrollseg" role="tablist" aria-label="أقسام الإدارة" style={{ margin: "14px 0" }}>
        {([["stores", "البقالات"], ["join", `طلبات الانضمام${pending.length ? ` (${num(pending.length)})` : ""}`], ["users", "الحسابات والمستخدمون"], ["plans", "الباقات والعمولات"]] as const).map(([id, t]) =>
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} onClick={() => { setTab(id); setMsg(null); }}>{t}</button>)}
      </div>
      {msg && <div className={msg.t === "err" ? "err" : "okmsg"} role="status">{msg.m}</div>}

      {(tab === "stores" || tab === "users") && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === "stores" ? "بحث بالاسم أو الحي أو بريد المالك" : "بحث بالبريد أو الجوال أو البقالة"} aria-label="بحث" style={{ flex: 1, minWidth: 200 }} />
        {tab === "stores" && <div className="seg" role="group" aria-label="الحالة">{([["all", "الكل"], ["on", "نشطة"], ["off", "موقوفة"]] as const).map(([v, t]) =>
          <button key={v} className={f === v ? "on" : ""} aria-pressed={f === v} onClick={() => setF(v)}>{t}</button>)}</div>}</div>}

      {tab === "stores" && <div className="card"><div className="tbl"><table>
        <thead><tr><th>البقالة</th><th>المالك</th><th>الباقة</th><th>المنتجات</th><th>المبيعات 30 يومًا</th><th>الطلبات</th><th>مستحق المنصة</th><th>آخر نشاط</th><th>الحالة</th><th></th></tr></thead>
        <tbody>{list.map((s) => (
          <tr key={s.id}>
            <td><b>{s.name}</b><div className="muted" style={{ fontSize: 12 }}>{[s.district, s.city].filter(Boolean).join("، ") || "—"} · <span dir="ltr">/{s.slug}</span></div></td>
            <td dir="ltr" style={{ fontSize: 12 }}>{s.owner_email ?? "—"}</td>
            <td><select aria-label={`باقة ${s.name}`} value={s.plan} disabled={busy === s.id} onChange={(e) => run(s.id, () => sb().rpc("admin_set_store_plan", { p_store: s.id, p_plan: e.target.value }), "تغيّرت الباقة")}>
              {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></td>
            <td>{num(s.products)}</td><td>{SAR(s.sales_30d)}<div className="muted" style={{ fontSize: 12 }}>{num(s.invoices_30d)} فاتورة</div></td>
            <td>{num(s.orders_30d)}</td><td>{SAR(due(s))}</td><td>{date(s.last_activity)}</td>
            <td><span className={`pill ${s.is_active ? "p-ok" : "p-bad"}`}>{s.is_active ? "نشطة" : s.review_status === "rejected" ? "مرفوضة" : "موقوفة"}</span></td>
            <td style={{ whiteSpace: "nowrap" }}><button className="btn sm ghost" onClick={() => setDet(s)}>التفاصيل</button>{" "}
              <button className={`btn sm ${s.is_active ? "ghost" : ""}`} disabled={busy === s.id} onClick={() => s.review_status === "rejected" ? review(s, true) : toggle(s)}>{s.is_active ? "إيقاف" : "تفعيل"}</button></td>
          </tr>))}</tbody></table></div>{!list.length && <p className="muted">لا نتائج.</p>}</div>}

      {tab === "join" && (pending.length ? <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))" }}>{pending.map((s) =>
        <div className="card" key={s.id}><h2 style={{ marginBottom: 4 }}>{s.name}</h2>
          <div className="muted" style={{ fontSize: 13, lineHeight: 1.8 }}>{[s.district && "حي " + s.district, s.city].filter(Boolean).join("، ") || "الموقع غير محدد"}<br />
            المالك: <span dir="ltr">{s.owner_email ?? "—"}</span>{s.owner_phone && <> · <span dir="ltr">{s.owner_phone}</span></>}<br />
            الرقم الضريبي: {s.vat_number ?? "لم يُدخل"} · السجل التجاري: {s.cr_number ?? "لم يُدخل"}<br />
            {num(s.products)} منتج · سُجّلت {date(s.created_at)}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}><button className="btn" disabled={busy === s.id} onClick={() => review(s, true)}>اعتماد وإظهار للعملاء</button>
            <button className="btn ghost" disabled={busy === s.id} onClick={() => review(s, false)}>رفض</button></div></div>)}</div>
        : <div className="card"><p className="muted">لا طلبات انضمام جديدة. كل بقالة تُنشأ من التسجيل تظهر هنا حتى تعتمدها.</p></div>)}

      {tab === "users" && <div className="card"><div className="tbl"><table>
        <thead><tr><th>الحساب</th><th>الأدوار</th><th>عميل لدى</th><th>آخر دخول</th><th>الحالة</th><th></th></tr></thead>
        <tbody>{ulist.map((u) => <tr key={u.id}>
          <td><b dir="ltr">{u.email ?? u.phone ?? "—"}</b><div className="muted" style={{ fontSize: 12 }}>منذ {date(u.created_at)}</div></td>
          <td style={{ whiteSpace: "normal" }}><div className="chips">{u.is_admin && <span className="pill p-info">مدير المنصة</span>}
            {u.roles.map((x, i) => <span key={i} className="pill p-warn">{ROLES[x.role] ?? x.role} · {x.store}</span>)}{!u.is_admin && !u.roles.length && <span className="muted">عميل</span>}</div></td>
          <td>{num(u.customer_of)} بقالة</td><td>{date(u.last_sign_in_at)}</td>
          <td><span className={`pill ${u.suspended ? "p-bad" : "p-ok"}`}>{u.suspended ? "موقوف" : "نشط"}</span></td>
          <td style={{ whiteSpace: "nowrap" }}>{!u.is_admin && u.id !== me && <button className="btn sm ghost" disabled={busy === u.id} onClick={() => {
            const reason = u.suspended ? "" : prompt("سبب الإيقاف (اختياري)") ?? null; if (reason === null) return;
            run(u.id, () => sb().rpc("admin_set_user_suspended", { p_user: u.id, p_suspend: !u.suspended, p_reason: reason }), u.suspended ? "فُعّل الحساب" : "أُوقف الحساب"); }}>{u.suspended ? "تفعيل" : "إيقاف"}</button>}{" "}
            {u.email && <button className="btn sm ghost" disabled={busy === u.id} onClick={() => run(u.id, () => sb().auth.resetPasswordForEmail(u.email!, { redirectTo: `${location.origin}/login` }), `أُرسل رابط إعادة تعيين كلمة المرور إلى ${u.email}`)}>إعادة تعيين كلمة المرور</button>}</td>
        </tr>)}</tbody></table></div></div>}

      {tab === "plans" && <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>{plans.map((p) => {
        const n = rows.filter((s) => s.plan === p.id).length; const v = pf[p.id];
        return (<form className="card" key={p.id} onSubmit={(e) => { e.preventDefault(); run(p.id, () => sb().rpc("admin_save_plan", { p_id: p.id, p_fee: Number(v.fee), p_pct: Number(v.pct) }), `حُفظت باقة ${p.name}`); }}>
          <h2 style={{ marginBottom: 2 }}>{p.name}</h2><div className="muted" style={{ fontSize: 12 }}>{num(n)} بقالة</div>
          <ul className="muted" style={{ fontSize: 13, paddingInlineStart: 18 }}>{p.features.map((x) => <li key={x}>{x}</li>)}</ul>
          <div className="form"><div className="field"><label htmlFor={`f-${p.id}`}>الاشتراك الشهري (ر.س)</label><input id={`f-${p.id}`} type="number" min="0" step="0.01" value={v.fee} onChange={(e) => setPf({ ...pf, [p.id]: { ...v, fee: e.target.value } })} /></div>
            <div className="field"><label htmlFor={`c-${p.id}`}>العمولة على الطلبات ٪</label><input id={`c-${p.id}`} type="number" min="0" max="50" step="0.1" value={v.pct} onChange={(e) => setPf({ ...pf, [p.id]: { ...v, pct: e.target.value } })} /></div></div>
          <button className="btn" style={{ marginTop: 10 }} disabled={busy === p.id}>حفظ</button></form>); })}</div>}

      {det && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="dT" onClick={(e) => e.target === e.currentTarget && setDet(null)} onKeyDown={(e) => e.key === "Escape" && setDet(null)}>
        <div className="card" style={{ maxWidth: 480 }}><h2 id="dT">{det.name}</h2><div className="tbl"><table><tbody>
          {([["الرابط", <a key="l" href={`/shop/${det.slug}`} target="_blank" rel="noreferrer" dir="ltr">/shop/{det.slug}</a>], ["المالك", det.owner_email ?? "—"], ["جوال المتجر", det.owner_phone ?? "—"],
            ["الموقع", [det.district, det.city].filter(Boolean).join("، ") || "—"], ["الرقم الضريبي", det.vat_number ?? "—"], ["السجل التجاري", det.cr_number ?? "—"],
            ["الباقة", plan(det.plan)?.name ?? det.plan], ["الفريق", num(det.members)], ["المنتجات", num(det.products)], ["مبيعات 30 يومًا", SAR(det.sales_30d)],
            ["طلبات مسلّمة 30 يومًا", SAR(det.online_30d)], ["مستحق المنصة", SAR(due(det))], ["المراجعة", REV[det.review_status][0] + (det.review_note ? ` · ${det.review_note}` : "")],
            ["تاريخ التسجيل", date(det.created_at)]] as [string, React.ReactNode][]).map(([a, b]) => <tr key={a}><td className="muted">{a}</td><td><b>{b}</b></td></tr>)}
        </tbody></table></div><button className="btn ghost" style={{ marginTop: 12 }} autoFocus onClick={() => setDet(null)}>إغلاق</button></div></div>}
    </div></div>
  );
}
