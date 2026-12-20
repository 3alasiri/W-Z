"use client";
import Link from "next/link";
import { SAR, num, PAY } from "@/lib/format";

type Pt = { d: string; v: number; n: number };
export type An = {
  days: number; vat_rate: number; cost: number; input_vat: number; low: number;
  kpi: { revenue: number; net: number; vat: number; invoices: number; avg: number; discount: number; online: number; online_n: number; customers: number };
  prev: { revenue: number; invoices: number };
  daily: Pt[]; hours: { h: number; v: number; n: number }[]; weekdays: { w: number; v: number }[];
  categories: { name: string; v: number }[]; top: { id: string; name: string; image_url: string | null; q: number; v: number; profit: number }[];
  payments: Record<string, number>;
  orders: { total: number; delivered: number; cancelled: number; open: number; delivery: number; pickup: number; online_paid: number };
  coupons: { code: string; uses: number; discount: number }[]; cust: { new: number; returning: number };
  stock: { value: number; expiring: number };
};
const DAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Delta({ now, before }: { now: number; before: number }) {
  if (!before) return <span className="muted" style={{ fontSize: 12 }}>لا مقارنة</span>;
  const d = Math.round(((now - before) / before) * 100);
  return <span className={`pill ${d >= 0 ? "p-ok" : "p-bad"}`}>{d >= 0 ? "▲" : "▼"} {num(Math.abs(d))}٪ عن الفترة السابقة</span>;
}
// أعمدة لسلسلة واحدة: لون واحد، تلميح عند المرور، وجدول بديل لقارئات الشاشة
function Cols({ data, label }: { data: { k: string; v: number; tip: string }[]; label: string }) {
  const mx = Math.max(1, ...data.map((x) => x.v));
  return (<>
    <div className="an-cols" role="img" aria-label={label}>
      {data.map((x) => <div key={x.k} className="an-col" data-tip={x.tip} tabIndex={0}>
        <span style={{ height: `${Math.max(x.v ? 3 : 0, (x.v / mx) * 100)}%` }} /><small>{x.k}</small></div>)}
    </div>
    <details className="an-tbl"><summary>عرض كجدول</summary><table><tbody>{data.map((x) => <tr key={x.k}><td>{x.k}</td><td>{x.tip}</td></tr>)}</tbody></table></details>
  </>);
}
function HBars({ rows }: { rows: { k: string; v: number; s: string }[] }) {
  const mx = Math.max(1, ...rows.map((r) => r.v));
  return <div className="an-h">{rows.map((r) => <div key={r.k} className="an-hr"><span className="t">{r.k}</span>
    <span className="b"><i style={{ width: `${(r.v / mx) * 100}%` }} /></span><b>{r.s}</b></div>)}</div>;
}

export default function AnalyticsClient({ a, store }: { a: An; store: string }) {
  const k = a.kpi, gross = k.net - a.cost, margin = pct(gross, k.net);
  const short = a.days > 31;
  const daily = a.daily.map((p) => ({ k: new Date(p.d).toLocaleDateString("ar-SA", short ? { day: "numeric", month: "numeric" } : { day: "numeric" }), v: Number(p.v),
    tip: `${new Date(p.d).toLocaleDateString("ar-SA", { weekday: "long", day: "numeric", month: "long" })}: ${SAR(p.v)} · ${num(p.n)} فاتورة` }));
  const hours = Array.from({ length: 24 }, (_, h) => { const x = a.hours.find((y) => y.h === h); return { k: String(h), v: Number(x?.v ?? 0), tip: `الساعة ${h}:00 — ${SAR(x?.v ?? 0)} · ${num(x?.n ?? 0)} فاتورة` }; });
  const peak = [...a.hours].sort((x, y) => y.v - x.v)[0];
  const bestDay = [...a.weekdays].sort((x, y) => y.v - x.v)[0];
  const outVat = Number(k.vat), inVat = Number(a.input_vat);
  return (<>
    <div className="head"><div><h1>الإحصائيات والتحليلات</h1><div className="sub">{store} · آخر {num(a.days)} يومًا</div></div>
      <div className="seg" role="group" aria-label="الفترة">{[7, 30, 90].map((d) =>
        <Link key={d} href={`/analytics?d=${d}`} prefetch={false} className={a.days === d ? "on" : ""} aria-current={a.days === d ? "page" : undefined}>{num(d)} يومًا</Link>)}</div></div>

    <div className="grid g4">
      <div className="card kpi"><div className="l">المبيعات (شاملة الضريبة)</div><div className="v">{SAR(k.revenue)}</div><Delta now={k.revenue} before={a.prev.revenue} /></div>
      <div className="card kpi"><div className="l">عدد الفواتير</div><div className="v">{num(k.invoices)}</div><Delta now={k.invoices} before={a.prev.invoices} /></div>
      <div className="card kpi"><div className="l">متوسط الفاتورة</div><div className="v">{SAR(k.avg)}</div></div>
      <div className="card kpi"><div className="l">مجمل الربح</div><div className="v">{SAR(gross)}</div><span className="muted" style={{ fontSize: 12 }}>هامش {num(margin)}٪ من الصافي</span></div>
    </div>

    <div className="card"><h2>المبيعات اليومية</h2><Cols data={daily} label="المبيعات اليومية" /></div>

    <div className="grid g2">
      <div className="card"><h2>المبيعات حسب الساعة</h2>
        <p className="muted" style={{ marginTop: -6, fontSize: 13 }}>{peak ? `الذروة الساعة ${peak.h}:00` : "لا بيانات"}{bestDay ? ` · أفضل يوم: ${DAYS[bestDay.w]}` : ""}</p>
        <Cols data={hours} label="المبيعات حسب الساعة" /></div>
      <div className="card"><h2>المبيعات حسب القسم</h2>
        {a.categories.length ? <HBars rows={a.categories.slice(0, 8).map((c) => ({ k: c.name, v: Number(c.v), s: `${SAR(c.v)} · ${num(pct(c.v, k.revenue))}٪` }))} /> : <p className="muted">لا مبيعات.</p>}</div>
    </div>

    <div className="card"><h2>الأكثر مبيعًا</h2><div className="tbl"><table>
      <thead><tr><th>#</th><th>المنتج</th><th>الكمية</th><th>المبيعات</th><th>الربح</th><th>الهامش</th></tr></thead>
      <tbody>{a.top.map((p, i) => <tr key={p.id}><td>{num(i + 1)}</td><td><b>{p.name}</b></td><td>{num(p.q)}</td><td>{SAR(p.v)}</td><td>{SAR(p.profit)}</td>
        <td>{num(pct(p.profit, p.v / (1 + a.vat_rate / 100)))}٪</td></tr>)}</tbody></table></div>
      {!a.top.length && <p className="muted">لا مبيعات في هذه الفترة.</p>}</div>

    <div className="grid g2">
      <div className="card"><h2>القنوات وطرق الدفع</h2>
        <HBars rows={[{ k: "نقطة البيع", v: k.revenue - k.online, s: SAR(k.revenue - k.online) }, { k: "الطلبات الأونلاين", v: Number(k.online), s: `${SAR(k.online)} · ${num(k.online_n)} طلب` },
          ...Object.entries(a.payments).map(([m, v]) => ({ k: PAY[m] ?? m, v: Number(v), s: SAR(v) }))]} /></div>
      <div className="card"><h2>الطلبات الأونلاين</h2>
        <HBars rows={[["مكتملة", a.orders.delivered], ["قيد التنفيذ", a.orders.open], ["ملغاة", a.orders.cancelled], ["توصيل", a.orders.delivery], ["استلام من المتجر", a.orders.pickup], ["مدفوعة إلكترونيًا", a.orders.online_paid]]
          .map(([t, v]) => ({ k: t as string, v: Number(v), s: `${num(v)} · ${num(pct(Number(v), a.orders.total))}٪` }))} />
        <p className="muted" style={{ fontSize: 12 }}>إجمالي {num(a.orders.total)} طلب · نسبة الإلغاء {num(pct(a.orders.cancelled, a.orders.total))}٪</p></div>
    </div>

    <div className="grid g2">
      <div className="card"><h2>العملاء والقسائم</h2>
        <div className="grid g2" style={{ gap: 10 }}>
          <div><div className="muted" style={{ fontSize: 12 }}>عملاء مسجّلون اشتروا</div><b style={{ fontSize: 22 }}>{num(k.customers)}</b></div>
          <div><div className="muted" style={{ fontSize: 12 }}>جدد / عائدون</div><b style={{ fontSize: 22 }}>{num(a.cust.new)} / {num(a.cust.returning)}</b></div>
        </div>
        <div className="tbl" style={{ marginTop: 10 }}><table><thead><tr><th>القسيمة</th><th>الاستخدام</th><th>الخصم</th></tr></thead>
          <tbody>{a.coupons.map((c) => <tr key={c.code}><td dir="ltr" style={{ textAlign: "right" }}><b>{c.code}</b></td><td>{num(c.uses)}</td><td>{SAR(c.discount)}</td></tr>)}
            <tr><td>إجمالي الخصومات</td><td /><td><b>{SAR(k.discount)}</b></td></tr></tbody></table></div></div>
      <div className="card"><h2>الضريبة والمخزون</h2><div className="tbl"><table><tbody>
        <tr><td>صافي المبيعات (قبل الضريبة)</td><td><b>{SAR(k.net)}</b></td></tr>
        <tr><td>ضريبة المخرجات ({num(a.vat_rate)}٪)</td><td><b>{SAR(outVat)}</b></td></tr>
        <tr><td>ضريبة المدخلات (على البضاعة المستلمة)</td><td><b>{SAR(inVat)}</b></td></tr>
        <tr><td><b>صافي الضريبة المستحقة</b></td><td><b>{SAR(outVat - inVat)}</b></td></tr>
        <tr><td>قيمة المخزون الحالي (بالتكلفة)</td><td><b>{SAR(a.stock.value)}</b></td></tr>
        <tr><td>حبات قريبة الانتهاء</td><td><b>{num(a.stock.expiring)}</b></td></tr>
        <tr><td>أصناف تحت حد الطلب</td><td><Link href="/alerts" prefetch={false}><b>{num(a.low)}</b></Link></td></tr>
      </tbody></table></div><p className="muted" style={{ fontSize: 12 }}>تقدير للمتابعة، والإقرار الرسمي من «المحاسبة».</p></div>
    </div>
  </>);
}
