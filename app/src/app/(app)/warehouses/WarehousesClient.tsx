"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase-browser";
import { SAR, num, expiryLabel } from "@/lib/format";

type Loc = { id: string; name: string; kind: string };
type B = { id: string; qty: number; expiry_date: string | null; unit_cost: number; location_id: string; products: { name: string; barcode: string } | null };

export default function WarehousesClient({ storeId, locs, batches, canEdit }: { storeId: string; locs: Loc[]; batches: B[]; canEdit: boolean }) {
  const r = useRouter();
  const [msg, setMsg] = useState<{ t: "err" | "ok"; m: string } | null>(null);
  const [sel, setSel] = useState<string>("all"); const [q, setQ] = useState("");
  const [nl, setNl] = useState({ name: "", kind: "warehouse" });
  const [tr, setTr] = useState<{ b: B; to: string; qty: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const per = (id: string) => batches.filter((b) => b.location_id === id);
  const list = useMemo(() => batches.filter((b) => (sel === "all" || b.location_id === sel) && (!q || b.products?.name.includes(q) || b.products?.barcode.includes(q))), [batches, sel, q]);
  const name = (id: string) => locs.find((l) => l.id === id)?.name ?? "—";
  const done = (m: string) => { setMsg({ t: "ok", m }); r.refresh(); };

  async function addLoc(e: React.FormEvent) {
    e.preventDefault(); if (!nl.name.trim()) return setMsg({ t: "err", m: "اكتب اسم الموقع" });
    const { error } = await supabaseBrowser().from("locations").insert({ store_id: storeId, name: nl.name.trim(), kind: nl.kind });
    if (error) return setMsg({ t: "err", m: error.message }); setNl({ name: "", kind: "warehouse" }); done("أُضيف الموقع");
  }
  async function rename(l: Loc) {
    const n = prompt("الاسم الجديد", l.name)?.trim(); if (!n || n === l.name) return;
    const { error } = await supabaseBrowser().from("locations").update({ name: n }).eq("id", l.id);
    if (error) setMsg({ t: "err", m: error.message }); else done("تغيّر الاسم");
  }
  async function transfer(e: React.FormEvent) {
    e.preventDefault(); if (!tr) return; setBusy(true);
    const { error } = await supabaseBrowser().rpc("transfer_stock", { p_batch: tr.b.id, p_location: tr.to, p_qty: Number(tr.qty) });
    setBusy(false); if (error) return setMsg({ t: "err", m: error.message }); setTr(null); done("تم التحويل");
  }

  return (<>
    <div className="head"><div><h1>المستودعات ومواقع المخزون</h1><div className="sub">الرفوف والمستودعات، والدفعات حسب الصلاحية، والتحويل بينها</div></div></div>
    {msg && <div className={msg.t === "err" ? "err" : "okmsg"} role="status">{msg.m}</div>}
    <div className="grid g4">
      {locs.map((l) => { const bs = per(l.id); return (
        <button key={l.id} className={`card kpi lockpi ${sel === l.id ? "on" : ""}`} onClick={() => setSel(sel === l.id ? "all" : l.id)} aria-pressed={sel === l.id}>
          <div className="l">{l.kind === "warehouse" ? "مستودع" : "رفوف"} · {l.name}</div>
          <div className="v">{num(bs.reduce((a, b) => a + Number(b.qty), 0))}</div>
          <span className="muted" style={{ fontSize: 12 }}>{num(new Set(bs.map((b) => b.products?.barcode)).size)} صنف · {SAR(bs.reduce((a, b) => a + b.qty * b.unit_cost, 0))}</span>
        </button>); })}
    </div>
    {canEdit && <form className="card" onSubmit={addLoc}><h2>إضافة موقع</h2><div className="form">
      <div className="field"><label htmlFor="ln">الاسم</label><input id="ln" value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} placeholder="مثال: غرفة التبريد" /></div>
      <div className="field"><label htmlFor="lk">النوع</label><select id="lk" value={nl.kind} onChange={(e) => setNl({ ...nl, kind: e.target.value })}><option value="warehouse">مستودع</option><option value="shelf">رفوف البيع</option></select></div>
      <button className="btn">إضافة</button></div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>{locs.map((l) => <button type="button" key={l.id} className="btn sm ghost" onClick={() => rename(l)}>تعديل اسم «{l.name}»</button>)}</div></form>}
    <div className="card">
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <h2 style={{ margin: 0, flex: 1 }}>الدفعات {sel !== "all" && `· ${name(sel)}`}</h2>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الباركود" aria-label="بحث" style={{ maxWidth: 260 }} />
        {sel !== "all" && <button className="btn sm ghost" onClick={() => setSel("all")}>كل المواقع</button>}</div>
      <div className="tbl"><table><thead><tr><th>المنتج</th><th>الموقع</th><th>الكمية</th><th>الصلاحية</th><th>التكلفة</th><th /></tr></thead>
        <tbody>{list.map((b) => <tr key={b.id}><td><b>{b.products?.name}</b><div className="muted" dir="ltr" style={{ fontSize: 11, textAlign: "right" }}>{b.products?.barcode}</div></td>
          <td>{name(b.location_id)}</td><td>{num(b.qty)}</td><td>{b.expiry_date ? expiryLabel(b.expiry_date) : "—"}</td><td>{SAR(b.unit_cost)}</td>
          <td>{canEdit && locs.length > 1 && <button className="btn sm ghost" onClick={() => setTr({ b, to: locs.find((l) => l.id !== b.location_id)!.id, qty: String(b.qty) })}>تحويل</button>}</td></tr>)}</tbody></table></div>
      {!list.length && <p className="muted">لا دفعات.</p>}
    </div>
    {tr && <div className="modal" role="dialog" aria-modal="true" aria-labelledby="trT" onClick={(e) => e.target === e.currentTarget && setTr(null)}>
      <form className="card" onSubmit={transfer} style={{ maxWidth: 420, margin: "auto" }}>
        <h2 id="trT">تحويل {tr.b.products?.name}</h2><p className="muted">من {name(tr.b.location_id)} · المتاح {num(tr.b.qty)}</p>
        <div className="form">
          <div className="field"><label htmlFor="tt">إلى</label><select id="tt" value={tr.to} onChange={(e) => setTr({ ...tr, to: e.target.value })}>
            {locs.filter((l) => l.id !== tr.b.location_id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
          <div className="field"><label htmlFor="tq">الكمية</label><input id="tq" type="number" min="0.001" step="any" max={tr.b.qty} value={tr.qty} onChange={(e) => setTr({ ...tr, qty: e.target.value })} autoFocus /></div></div>
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}><button className="btn" disabled={busy}>تحويل</button><button type="button" className="btn ghost" onClick={() => setTr(null)}>إلغاء</button></div>
      </form></div>}
  </>);
}
