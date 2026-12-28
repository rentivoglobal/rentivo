// The look of every Rentivo email. No imports, so the sign-up and reset templates can be built from it too
// (supabase/email-templates/build.mjs).

export const SITE = "https://www.rentivos.com.ng";
// PNG on our own domain: Gmail and Outlook do not show SVG, and filters prefer pictures from the sender's domain.
const ART = `${SITE}/email`;

export type Tone = "lilac" | "green" | "amber" | "red" | "grey";
export type Scene = "mail" | "key" | "ask" | "yes" | "taken" | "wait" | "paused" | "papers" | "approved" | "inspected" | "money" | "boost" | "alert" | "team";
export interface Home { title: string; area?: string; price?: number; period?: string; bedrooms?: number; photo?: string }
export interface Email {
  title: string; preview: string; scene: Scene; chip?: string; tone?: Tone; hello?: string; text: string[]; quote?: string; home?: Home | null;
  code?: string; button?: { label: string; href: string }; after?: string; tip?: string; why: string;
}

const TONES: Record<Tone, [string, string]> = {
  lilac: ["#F3E8FF", "#4C1D95"], green: ["#E8F7EE", "#16794A"], amber: ["#FEF7EA", "#8A4B00"], red: ["#FEF3F2", "#B42318"], grey: ["#F1EFF6", "#5D5D78"]
};
const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const PERIODS: Record<string, string> = { per_year: "a year", per_month: "a month", per_night: "a night" };
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
const facts = (h: Home) => [h.price ? `${naira(h.price)} ${PERIODS[h.period || ""] || ""}`.trim() : "", h.bedrooms ? `${h.bedrooms} bedroom${h.bedrooms === 1 ? "" : "s"}` : ""].filter(Boolean);

/** Resized by ImageKit, so a phone on data does not download the full photo. */
const heroPhoto = (url?: string) => url && /^https:\/\/ik\.imagekit\.io\//.test(url) ? `${url.split("?")[0]}?tr=w-1120,h-600,fo-auto,f-jpg,q-75` : "";

export function renderEmail(e: Email): { html: string; text: string } {
  const x = escapeHtml;
  const [bg, ink] = TONES[e.tone || "lilac"];
  // A photo of a home that is gone, or a problem, sells the wrong thing: those keep the drawing.
  const photo = ["ask", "yes", "inspected", "boost", "wait"].includes(e.scene) && e.tone !== "grey" ? heroPhoto(e.home?.photo) : "";
  const row = (html: string, pad: string) => `<tr><td class="px" style="padding:${pad};${FONT}">${html}</td></tr>`;
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#11112B;">${x(t)}</p>`;

  const home = e.home ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #E4E1ED;border-radius:14px;border-collapse:separate;"><tr><td style="padding:16px 18px;${FONT}">
<div style="font-size:16px;line-height:1.4;font-weight:700;color:#000052;">${x(e.home.title)}</div>
${e.home.area ? `<div style="font-size:14px;line-height:1.5;color:#5D5D78;">${x(e.home.area)}, Ibadan</div>` : ""}
${facts(e.home).length ? `<div style="padding-top:8px;font-size:15px;line-height:1.5;font-weight:600;color:#11112B;">${x(facts(e.home).join("  ·  "))}</div>` : ""}
</td></tr></table>` : "";

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="x-apple-disable-message-reformatting">
<title>${x(e.title)}</title>
<style>@media only screen and (max-width:480px){.px{padding-left:22px!important;padding-right:22px!important}.h1{font-size:23px!important}.out{padding:20px 10px!important}.code{font-size:32px!important;letter-spacing:7px!important}}</style></head>
<body style="margin:0;padding:0;background:#F4F3F8;">
<div style="display:none;max-height:0;overflow:hidden;">${x(e.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F4F3F8"><tr><td class="out" align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td align="center" style="padding:0 0 20px;"><a href="${SITE}"><img src="${ART}/logo.png" width="56" height="62" alt="Rentivo" style="display:block;border:0;${FONT};font-size:20px;font-weight:700;color:#000052;"></a></td></tr>
<tr><td bgcolor="#FFFFFF" style="background:#FFFFFF;border-radius:20px;overflow:hidden;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td><img src="${photo ? x(photo) : `${ART}/${e.scene}.png`}" width="560" alt="${photo ? x(e.home!.title) : ""}" style="display:block;width:100%;height:auto;border:0;border-radius:20px 20px 0 0;"></td></tr>
${e.chip ? row(`<span style="display:inline-block;padding:6px 12px;border-radius:99px;background:${bg};color:${ink};font-size:13px;line-height:1.3;font-weight:700;">${x(e.chip)}</span>`, "28px 36px 0") : ""}
${row(`<h1 class="h1" style="margin:0;font-size:26px;line-height:1.25;font-weight:800;letter-spacing:-.4px;color:#000052;">${x(e.title)}</h1>`, `${e.chip ? 14 : 30}px 36px 14px`)}
${row(`${e.hello ? p(`Hello ${e.hello},`) : ""}${e.text.map(p).join("")}`, "0 36px 4px")}
${e.quote ? row(`<div style="padding:14px 18px;border-radius:4px 16px 16px 16px;background:#F4EEFF;font-size:16px;line-height:1.55;color:#11112B;">${x(e.quote)}</div>`, "4px 36px 18px") : ""}
${home ? row(home, "4px 36px 20px") : ""}
${e.code ? row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td class="code" align="center" style="padding:22px 8px;border-radius:14px;background:#F4EEFF;${FONT};font-size:38px;line-height:1.1;font-weight:800;letter-spacing:10px;color:#000052;">${x(e.code)}</td></tr></table>`, "4px 36px 20px") : ""}
${e.button ? row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#000052" style="border-radius:12px;"><a href="${x(e.button.href)}" style="display:block;padding:16px 20px;${FONT};font-size:16px;line-height:1.3;font-weight:700;color:#FFFFFF;text-decoration:none;">${x(e.button.label)}</a></td></tr></table>`, "4px 36px 20px") : ""}
${e.after ? row(`<p style="margin:0;font-size:14px;line-height:1.6;color:#5D5D78;">${x(e.after)}</p>`, "0 36px 16px") : ""}
${e.tip ? row(`<div style="padding:14px 0 0;border-top:1px solid #E4E1ED;font-size:14px;line-height:1.6;color:#5D5D78;"><strong style="color:#11112B;">Stay safe.</strong> ${x(e.tip)}</div>`, "4px 36px 8px") : ""}
<tr><td style="height:20px;line-height:20px;font-size:0;">&nbsp;</td></tr>
</table></td></tr>
<tr><td align="center" class="px" style="padding:24px 36px 0;${FONT};font-size:13px;line-height:1.7;color:#5D5D78;">
<a href="${SITE}/help" style="color:#000052;">Help</a> &nbsp;·&nbsp; <a href="${SITE}/privacy" style="color:#000052;">Privacy</a> &nbsp;·&nbsp; <a href="${SITE}/terms" style="color:#000052;">Terms</a>
<br>${x(e.why)}<br>Rentivo, Ibadan, Nigeria</td></tr>
</table></td></tr></table></body></html>`;

  // Email with no plain version is one of the things spam filters mark down.
  const text = [e.title, e.hello && `Hello ${e.hello},`, ...e.text, e.quote && `"${e.quote}"`,
    e.home && [e.home.title, e.home.area && `${e.home.area}, Ibadan`, ...facts(e.home)].filter(Boolean).join("\n"),
    e.code, e.button && `${e.button.label}: ${e.button.href}`, e.after, e.tip, `${e.why}\nRentivo, Ibadan, Nigeria\n${SITE}/help`].filter(Boolean).join("\n\n");
  return { html, text };
}

export interface Notice { kind: string; title: string; body: string; link: string; link_label: string; full_name: string; home?: Home | null }

// What each message is about. Checked top to bottom against the title, without any home's name.
const LOOKS: [RegExp, Scene, string, Tone][] = [
  [/papers|one more thing/, "papers", "", "lilac"],
  [/you are approved/, "approved", "Approved", "green"],
  [/could not approve/, "alert", "Not approved", "red"],
  [/stopped your account/, "alert", "Account stopped", "red"],
  [/account is open/, "approved", "Account open", "green"],
  [/paid you back/, "money", "Refund sent", "green"],
  [/payment did not/, "money", "Payment needed", "amber"],
  [/^you are on/, "money", "Payment received", "green"],
  [/boost/, "boost", "Boosted", "lilac"],
  [/still waiting/, "wait", "Still waiting for you", "amber"],
  [/is asking about/, "ask", "New enquiry", "lilac"],
  [/we asked the landlord/, "ask", "Asked", "lilac"],
  [/^good news/, "yes", "Available", "green"],
  [/been taken|no longer on rentivo/, "taken", "No longer available", "grey"],
  [/no longer interested/, "taken", "Enquiry closed", "grey"],
  [/no answer yet/, "wait", "No answer yet", "amber"],
  [/still free\?/, "wait", "Needs your answer", "amber"],
  [/approved and waiting/, "approved", "Approved, not live yet", "amber"],
  [/paused/, "paused", "Paused", "amber"],
  [/is live|live again|is back/, "yes", "Live", "green"],
  [/passed its/, "inspected", "Inspected", "green"],
  [/something to fix|did not pass|needs a change/, "inspected", "Something to fix", "amber"],
  [/report/, "team", "Your report", "lilac"]
];

export function noticeEmail(n: Notice, app = SITE): { html: string; text: string } {
  const team = n.kind.startsWith("team_");
  const bare = n.title.replace(/".*"/g, "").trim().toLowerCase();
  const found = team ? undefined : LOOKS.find(([re]) => re.test(bare));
  const [, scene, label, tone] = found || [null, "team" as Scene, team ? "For the team" : "", "lilac" as Tone];
  const chip = label || (/one more thing/.test(bare) ? "Needs you" : /checking your papers/.test(bare) ? "Being checked" : "");
  const said = /^They wrote: "([\s\S]*)" (Is it still free\?[\s\S]*)$/.exec(n.body);
  // Links always go to this site, whatever the row says.
  const path = n.link.startsWith("/") && !n.link.startsWith("//") ? n.link : "/";
  const renter = path.startsWith("/account/enquiries");
  return renderEmail({
    title: n.title.replace(/"(.*)"/, "“$1”"), preview: (said ? said[2] : n.body).slice(0, 120), scene, chip, tone: /one more thing/.test(bare) ? "amber" : tone,
    hello: (n.full_name || "").trim().split(/\s+/)[0] || "there",
    text: [said ? said[2] : n.body], quote: said?.[1], home: n.home,
    button: { label: n.link_label, href: app + path },
    tip: renter ? "See a home before you pay anyone. Rentivo never charges you to view one." : undefined,
    why: team ? "You get this because you are on the Rentivo team." : "You get this because of something on your Rentivo account."
  });
}
