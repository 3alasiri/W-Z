export const THEMES = [
  { id: "keeta", name: "كيتا", hint: "أصفر وأسود (افتراضي)", sw: ["#f6f6f4", "#ffd200", "#141414"] },
  { id: "glass", name: "زجاجي", hint: "شبه شفاف حيوي", sw: ["#eef0ff", "#5b4cff", "#ff5fa2"] },
  { id: "rose", name: "عنّابي", hint: "خمري أنيق", sw: ["#f8f4f5", "#7d2443", "#c9973a"] },
  { id: "royal", name: "ملكي", hint: "كحلي وذهبي", sw: ["#f4f5f9", "#1f3a6e", "#d9a032"] },
  { id: "ocean", name: "محيط داكن", hint: "داكن أزرق", sw: ["#0b1220", "#5aa9ff", "#ffcf6a"] },
] as const;
const OK = ["keeta", "glass", "rose", "royal", "ocean"];

export const FONTS = [
  { id: "tajawal", name: "تجوال", family: "Tajawal" },
  { id: "plex", name: "IBM Plex عربي", family: "IBM Plex Sans Arabic" },
  { id: "cairo", name: "القاهرة", family: "Cairo" },
  { id: "almarai", name: "المراعي", family: "Almarai" },
  { id: "readex", name: "ريدكس", family: "Readex Pro" },
] as const;

export const FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;700&family=Cairo:wght@400;600;700&family=Almarai:wght@400;700;800&family=Readex+Pro:wght@400;500;700&display=swap";

/** يُنفَّذ قبل عرض الصفحة لتطبيق المظهر والخط المحفوظين دون وميض */
export const BOOT_SCRIPT = `(function(){try{var d=document.documentElement,t=localStorage.getItem('ui-theme')||'keeta',f=localStorage.getItem('ui-font')||'tajawal';
if(['keeta','glass','rose','royal','ocean'].indexOf(t)<0){t='keeta'}d.setAttribute('data-theme',t);d.setAttribute('data-font',f)}catch(e){}})()`;

export function applyAppearance(theme: string, font: string) {
  const d = document.documentElement;
  const t = OK.includes(theme) ? theme : "keeta";
  d.setAttribute("data-theme", t); d.setAttribute("data-font", font);
  try { localStorage.setItem("ui-theme", theme); localStorage.setItem("ui-font", font); } catch {}
}
