import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// تحديد المعدل لكل عنوان IP لمسارات الـ API (في ذاكرة الخادم؛ يكفي لنسخة واحدة، ويُستكمل بحدود Supabase وقاعدة البيانات)
const LIMITS: [RegExp, number][] = [[/^\/api\/assistant/, 20], [/^\/api\/pay\//, 20], [/^\/api\/barcode/, 60], [/^\/api\//, 120]];
const hits = new Map<string, { n: number; t: number }>();
function limited(key: string, max: number) {
  const now = Date.now(), h = hits.get(key);
  if (!h || now - h.t > 60_000) { hits.set(key, { n: 1, t: now }); if (hits.size > 5000) hits.clear(); return false; }
  h.n++; return h.n > max;
}
const ip = (req: NextRequest) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";
const log = (kind: string, req: NextRequest, extra = "") => console.warn(`[security] ${kind} ${req.method} ${req.nextUrl.pathname} ip=${ip(req)} ${extra}`);

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const prod = process.env.NODE_ENV === "production";

  // فرض HTTPS خلف الوكيل
  if (prod && req.headers.get("x-forwarded-proto") === "http" && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.get("host") ?? "")) {
    const u = req.nextUrl.clone(); u.protocol = "https:"; return NextResponse.redirect(u, 308);
  }

  if (pathname.startsWith("/api/")) {
    // حماية CSRF: الطلبات المغيِّرة يجب أن تأتي من نفس الموقع (عدا إشعار بوابة الدفع)
    if (req.method !== "GET" && req.method !== "HEAD" && !pathname.startsWith("/api/pay/webhook")) {
      const origin = req.headers.get("origin"), host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
      const site = req.headers.get("sec-fetch-site");
      const sameOrigin = origin ? (() => { try { return new URL(origin).host === host; } catch { return false; } })() : site === "same-origin";
      if (!sameOrigin) { log("csrf_blocked", req, `origin=${origin}`); return NextResponse.json({ error: "طلب مرفوض" }, { status: 403 }); }
      if (!(req.headers.get("content-type") ?? "").includes("application/json")) { log("bad_content_type", req); return NextResponse.json({ error: "نوع المحتوى غير مقبول" }, { status: 415 }); }
    }
    const max = LIMITS.find(([re]) => re.test(pathname))![1];
    if (limited(ip(req) + ":" + pathname.split("/").slice(0, 3).join("/"), max)) {
      log("rate_limited", req);
      return NextResponse.json({ error: "طلبات كثيرة، حاول بعد دقيقة" }, { status: 429, headers: { "Retry-After": "60" } });
    }
  }

  let res = NextResponse.next({ request: req });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req });
        // كوكيز الجلسة: HttpOnly غير ممكن لأن مكتبة Supabase في المتصفح تقرؤها، لكن نفرض Secure وSameSite
        list.forEach(({ name, value, options }) => res.cookies.set(name, value, { ...options, sameSite: "lax", secure: prod, path: options?.path ?? "/" }));
      },
    },
  });
  await sb.auth.getUser();
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
