// EAN-13: رقم التحقق، وتوليد باركود داخلي (200…)، ورسم SVG للملصق
export const eanCheck = (d12: string) => d12 + ((10 - ([...d12].reduce((a, c, i) => a + +c * (i % 2 ? 3 : 1), 0) % 10)) % 10);
export const isEan13 = (c: string) => /^\d{13}$/.test(c) && eanCheck(c.slice(0, 12)) === c;
export const newInternal = (taken: Set<string>) => { for (;;) { const c = eanCheck("200" + String(Math.floor(Math.random() * 1e9)).padStart(9, "0")); if (!taken.has(c)) return c; } };
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((x) => [...x].map((c) => (c === "0" ? "1" : "0")).join("")), G = R.map((x) => [...x].reverse().join(""));
const PAR = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
export function eanSvg(code: string) {
  if (!/^\d{13}$/.test(code)) return "";
  let bits = "101"; for (let i = 1; i < 7; i++) bits += (PAR[+code[0]][i - 1] === "L" ? L : G)[+code[i]];
  bits += "01010"; for (let i = 7; i < 13; i++) bits += R[+code[i]]; bits += "101";
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  const bars = [...bits].map((b, i) => (b === "1" ? `<rect x="${i + 9}" y="0" width="1" height="${guard.has(i) ? 58 : 52}"/>` : "")).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 113 66"><g fill="#000">${bars}</g><g font-family="monospace" font-size="8" text-anchor="middle"><text x="4" y="64">${code[0]}</text><text x="33" y="64">${code.slice(1, 7)}</text><text x="79" y="64">${code.slice(7)}</text></g></svg>`;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export function printLabels(items: { name: string; code: string; price: string }[]) {
  const w = window.open("", "_blank", "width=420,height=600"); if (!w) return false;
  w.document.write(`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><title>ملصقات الباركود</title><style>body{font-family:Tajawal,system-ui,sans-serif;margin:0;padding:8px}
.l{width:50mm;padding:3mm;border:1px dashed #bbb;margin:2mm;display:inline-block;text-align:center;page-break-inside:avoid}.l b{font-size:10pt;display:block}.l svg{width:100%;height:auto}.p{font-size:13pt;font-weight:800}
@media print{.l{border:0}}</style>${items.map((x) => `<div class="l"><b>${esc(x.name)}</b>${eanSvg(x.code) || `<div style="font-family:monospace">${esc(x.code)}</div>`}<div class="p">${esc(x.price)}</div><small>شامل الضريبة</small></div>`).join("")}
<script>onload=()=>{print()}</script></html>`);
  w.document.close(); return true;
}
