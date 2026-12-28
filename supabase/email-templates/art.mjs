// Draws the pictures used in emails into frontend/public/email. Run: node art.mjs (needs Playwright).
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');
const pub = new URL('../../frontend/public/', import.meta.url).pathname, out = pub + 'email/';
mkdirSync(out, { recursive: true });
const N = '#000052', L = '#BE89FF', W = '#FFFFFF', G = '#16794A', A = '#F2A93B', R = '#D8453A';
const PAL = { lilac: ['#EFE4FF', '#DCC5FF', '#C9A6FF'], green: ['#DDF3E6', '#BFE6CF', '#9AD5B3'], amber: ['#FDEFD3', '#FADFAE', '#F3C97E'], red: ['#FDE3E0', '#F8C6C1', '#EFA59E'], grey: ['#E9E6F1', '#D6D1E3', '#BFB8D1'] };
const r = (x, y, w, h, f, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${f}"/>`;
const c = (x, y, q, f) => `<circle cx="${x}" cy="${y}" r="${q}" fill="${f}"/>`;
const s = (d, col, w = 8) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const tick = (x, y, col = W, k = 1) => s(`M${x - 13 * k} ${y + k}l${9 * k} ${9 * k}l${17 * k} ${-19 * k}`, col, 7 * k);
// A street of Ibadan bungalows and low blocks, behind whatever the email is about.
const small = (x, w, h, roof, wall) => `<path d="M${x - 8} ${250 - h}L${x + w / 2} ${250 - h - w * .3}L${x + w + 8} ${250 - h}z" fill="${roof}"/>${r(x, 250 - h, w, h, wall)}${r(x + w * .18, 250 - h * .7, w * .2, h * .3, roof, 2)}${r(x + w * .62, 250 - h * .7, w * .2, h * .3, roof, 2)}`;
const street = ([, b, d]) => `<path d="M0 205Q110 150 230 192T450 172T560 188V280H0z" fill="${b}" opacity=".6"/>${small(24, 78, 52, d, b)}${small(120, 60, 38, d, b)}${small(382, 62, 42, d, b)}${small(462, 80, 56, d, b)}${r(0, 250, 560, 30, d)}`;
const tree = (x, f) => r(x - 3, 205, 6, 46, N) + c(x, 188, 24, f) + c(x - 14, 203, 16, f) + c(x + 14, 203, 16, f);
const house = (lit, door = L) => `<path d="M176 138L280 62L384 138z" fill="${N}"/>${r(326, 74, 20, 40, N)}${r(194, 136, 172, 114, W)}${r(256, 178, 48, 72, door, 4)}${c(294, 216, 3.5, N)}${[210, 322].map((x) => r(x, 164, 30, 36, lit, 4) + s(`M${x + 15} 164v36M${x} 182h30`, N, 3)).join('')}`;
const badge = (f, inner, x = 384, y = 84) => c(x, y, 42, W) + c(x, y, 34, f) + `<g transform="translate(${x} ${y})">${inner}</g>`;
const sheet = `<g transform="rotate(-6 280 150)">${r(206, 56, 132, 172, L, 12)}</g>${r(218, 50, 132, 176, W, 12)}${r(238, 76, 46, 46, '#F3E8FF', 8)}${c(261, 93, 8, N)}<path d="M246 116q15-18 30 0z" fill="${N}"/>${[82, 98, 114].map((y, i) => r(296, y, [34, 26, 34][i], 6, '#D6D1E3', 3)).join('')}${[142, 160, 178, 196].map((y, i) => r(238, y, [92, 78, 92, 54][i], 7, '#E4E1ED', 3.5)).join('')}`;
const ART = {
  mail: ['lilac', `<path d="M178 122L280 48L382 122V228a14 14 0 0 1-14 14H192a14 14 0 0 1-14-14z" fill="${N}"/>${r(204, 72, 152, 120, W, 10)}<path d="M280 88l42 32v44h-84v-44z" fill="${L}"/>${r(268, 134, 24, 30, N, 3)}<path d="M178 126L280 194L382 126V228a14 14 0 0 1-14 14H192a14 14 0 0 1-14-14z" fill="#1B1B68"/><path d="M184 238L262 182M376 238L298 182" stroke="${N}" stroke-width="4"/>`],
  key: ['lilac', `${s('M238 126v-26a42 42 0 0 1 84 0v26', N, 16)}${r(212, 122, 136, 116, N, 18)}${c(280, 170, 16, L)}<path d="M273 176h14l5 34h-24z" fill="${L}"/>`],
  ask: ['lilac', `${house('#FFE3A3')}<path d="M338 34h92a16 16 0 0 1 16 16v44a16 16 0 0 1-16 16h-52l-22 20v-20h-18a16 16 0 0 1-16-16V50a16 16 0 0 1 16-16z" fill="${L}"/>${[360, 384, 408].map((x) => c(x, 72, 6, N)).join('')}`],
  yes: ['green', tree(150, '#5FB98A') + tree(414, '#5FB98A') + house('#FFD66B', '#5FB98A') + badge(G, tick(-2, 0))],
  taken: ['grey', house('#D6D1E3', '#BFB8D1') + `${s('M104 250V140h66', N, 6)}<g transform="translate(102 152)">${r(-4, 0, 88, 40, '#5D5D78', 6)}<text x="40" y="27" text-anchor="middle" font-family="Helius,Arial" font-weight="700" font-size="19" fill="${W}">Taken</text></g>`],
  wait: ['amber', house('#FFD66B', A) + badge(A, s('M0 -17V2L12 10', N, 6))],
  paused: ['amber', house('#E9E6F1', A) + badge(N, r(-12, -14, 8, 28, W, 3) + r(4, -14, 8, 28, W, 3))],
  papers: ['lilac', sheet + badge(L, s('M-13 2q13 -20 26 0', N, 5) + c(0, 3, 5, N) + s('M-13 2q13 17 26 0', N, 5), 366, 196)],
  approved: ['green', sheet + badge(G, tick(-2, 0), 366, 196)],
  inspected: ['lilac', house('#FFE3A3') + `${s('M424 142l24 30', N, 13)}${c(400, 108, 42, N)}${c(400, 108, 31, '#F7F1FF')}${tick(398, 108, G, 1)}`],
  money: ['lilac', `<g transform="rotate(-7 280 150)">${r(176, 82, 208, 130, L, 16)}</g>${r(180, 90, 208, 130, N, 16)}${r(180, 118, 208, 22, '#1B1B68')}${r(200, 158, 38, 28, A, 5)}${r(200, 198, 84, 7, '#5D5DA0', 3.5)}<text x="346" y="203" text-anchor="middle" font-family="Helius,Arial" font-weight="700" font-size="38" fill="${W}">₦</text>`],
  boost: ['lilac', house('#FFD66B') + badge(L, s('M0 15V-14M-12 -3L0 -15L12 -3', N, 7)) + [[140, 90], [166, 50], [446, 140]].map(([x, y]) => `<path d="M${x} ${y - 12}l4 8 8 4-8 4-4 8-4-8-8-4 8-4z" fill="${A}"/>`).join('')],
  alert: ['red', sheet + badge(R, s('M0 -15V3', W, 7) + c(0, 15, 4.5, W), 366, 196)],
  team: ['lilac', `${r(206, 54, 148, 188, N, 16)}${r(220, 72, 120, 156, W, 8)}${r(248, 42, 64, 26, L, 8)}${[96, 132, 168].map((y, i) => (i < 2 ? c(242, y + 8, 11, G) + tick(241, y + 8, W, .5) : `<circle cx="242" cy="${y + 8}" r="9.5" fill="none" stroke="#BFB8D1" stroke-width="3"/>`) + r(262, y + 4, [62, 50, 58][i], 8, '#D6D1E3', 4)).join('')}`]
};
const font = readFileSync(pub + 'fonts/Helius-Bold.otf').toString('base64');
const b = await chromium.launch(), page = await b.newPage({ viewport: { width: 560, height: 240 }, deviceScaleFactor: 2 });
const shoot = (svg, name, w, h, clear) => page.setViewportSize({ width: w, height: h }).then(() => page.setContent(`<style>@font-face{font-family:Helius;font-weight:700;src:url(data:font/otf;base64,${font})}*{margin:0}svg,img{display:block}</style>${svg}`)).then(() => page.evaluate(() => document.fonts.load('700 20px Helius', '₦T'))).then(() => page.screenshot({ path: `${out}${name}.png`, omitBackground: clear }));
for (const [name, [pal, art]] of Object.entries(ART)) await shoot(`<svg width="560" height="240" viewBox="0 20 560 240"><rect y="0" width="560" height="280" fill="${PAL[pal][0]}"/>${street(PAL[pal])}${art}</svg>`, name, 560, 240);
await shoot(readFileSync(pub + 'RENTIVO-lockup.svg', 'utf8').replace(/<\?xml.*?\?>/, '').replace('viewBox="1880 1930 1140 1260"', 'viewBox="1820 1900 1260 1400" width="56" height="62"'), 'logo', 56, 62, true);
await b.close();
