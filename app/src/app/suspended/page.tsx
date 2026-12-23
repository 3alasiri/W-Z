import Link from "next/link";
export const metadata = { title: "الحساب موقوف · بقالتي الذكية" };
export default function Suspended() {
  return (<div className="auth" style={{ gridTemplateColumns: "1fr" }}><div className="side-form"><div className="card">
    <h1>الحساب موقوف</h1><p className="muted">أوقفت إدارة المنصة هذا الحساب، فلا يمكنه الوصول إلى البقالات. تواصل مع إدارة المنصة لمعرفة السبب وإعادة التفعيل.</p>
    <Link href="/login" className="btn ghost">تسجيل الدخول بحساب آخر</Link></div></div></div>);
}
