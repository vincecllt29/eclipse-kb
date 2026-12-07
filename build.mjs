// Eclipse Customer Agent Knowledge Base: static site generator.
// Usage: node build.mjs [--today=YYYY-MM-DD]
// Reads data/*.json, writes dist/ (site) and klaviyo-snippets.json (for the Klaviyo sync).
import fs from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const OUT = path.join(ROOT, "dist");
// Data files live in data/ or, if that folder is absent (flat GitHub upload), at the repo root.
const DATA = fs.existsSync(path.join(ROOT, "data")) ? path.join(ROOT, "data") : ROOT;
const read = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const cfg = read("config.json");
const ev = read("events.json");
const faq = read("faq.json");

const arg = process.argv.find((a) => a.startsWith("--today="));
const TODAY = arg ? arg.split("=")[1] : new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

// ---------- helpers ----------
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MON = MONTHS.map((m) => m.slice(0, 3));
const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const d = (iso) => { const [y, m, dd] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
const wd = (iso) => WD[d(iso).getUTCDay()];
const longDate = (iso) => { const x = d(iso); return `${wd(iso)}, ${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`; };
const shortDate = (iso) => { const x = d(iso); return `${MON[x.getUTCMonth()]} ${x.getUTCDate()}`; };
const year = (iso) => d(iso).getUTCFullYear();
const time = (hhmm) => { let [h, m] = hhmm.split(":").map(Number); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return m ? `${h}:${String(m).padStart(2, "0")}${ap}` : `${h}${ap}`; };
const slugify = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const locById = Object.fromEntries(cfg.locations.map((l) => [l.id, l]));
const TZ_FULL = { PT: "Pacific", ET: "Eastern", CT: "Central", MT: "Mountain" };
const TZ_OFFSET = { PT: "-08:00", ET: "-05:00", CT: "-06:00", MT: "-07:00" }; // December (standard time)

// Group consecutive days that share the same hours: "Wednesday, December 9 to Saturday, December 12: 10AM to 6PM PT"
function hoursLines(days, tz) {
  const groups = [];
  for (const day of days) {
    const g = groups[groups.length - 1];
    if (g && g.start === day.start && g.end === day.end) g.to = day.date;
    else groups.push({ from: day.date, to: day.date, start: day.start, end: day.end });
  }
  return groups.map((g) => `${g.from === g.to ? longDate(g.from) : `${longDate(g.from)} to ${longDate(g.to)}`}: ${time(g.start)} to ${time(g.end)} ${tz}`);
}

// ---------- events model ----------
const events = ev.events.map((e) => {
  const first = e.days[0].date, last = e.days[e.days.length - 1].date;
  const status = last < TODAY ? "ended" : first <= TODAY ? "happening-now" : "upcoming";
  const loc = locById[e.location_id];
  if (!loc) throw new Error(`Unknown location_id ${e.location_id} for event ${e.id}`);
  const range = `${shortDate(first)} to ${shortDate(last)}, ${year(last)}`;
  const slug = slugify(`${e.brand} ${e.city} ${MON[d(first).getUTCMonth()]} ${year(first)}`);
  const track = (u) => { const m = String(u || "").match(/(\d{9,})/g); return m ? `https://www.eventbrite.com/e/${m[m.length - 1]}?aff=crm` : u; };
  const vip = e.vip_preview ? { ...e.vip_preview, rsvp_url: e.vip_preview.rsvp_url ? track(e.vip_preview.rsvp_url) : undefined } : e.vip_preview;
  return { ...e, rsvp_url: track(e.rsvp_url), vip_preview: vip, first, last, status, loc, range, slug, url: `${cfg.site_url}/events/${slug}/` };
}).filter((e) => e.status !== "ended").sort((a, b) => (a.first < b.first ? -1 : 1));

const STATUS_LABEL = { "happening-now": "Happening now", upcoming: "Upcoming" };

// ---------- online sales (from Shopify Sale Event entries, location = online) ----------
// events.json > online_sales: [{ handle, brand, start (ISO UTC), end (ISO UTC), summary, shop_url }]
const fmtParts = (iso, tz) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
const localDate = (iso, tz) => { const p = fmtParts(iso, tz); return `${p.year}-${p.month}-${p.day}`; };
const localTime = (iso, tz) => { const p = fmtParts(iso, tz); return time(`${p.hour}:${p.minute}`); };
const ET = "America/New_York", PT = "America/Los_Angeles";
const online = (ev.online_sales || []).map((o) => {
  const first = localDate(o.start, ET), last = localDate(o.end, PT);
  const status = last < TODAY ? "ended" : first <= TODAY ? "happening-now" : "upcoming";
  const title = `${o.brand} Online Sample Sale`;
  const range = `${shortDate(first)} to ${shortDate(last)}, ${year(last)}`;
  const slug = slugify(`${o.brand} online ${MON[d(first).getUTCMonth()]} ${year(first)}`);
  const opens = `${longDate(first)} at ${localTime(o.start, ET)} ET (${localTime(o.start, PT)} PT)`;
  const ends = `${longDate(last)} at ${localTime(o.end, PT)} PT`;
  const shop = o.shop_url || `${cfg.website.replace(/\/$/, "")}/pages/sale-event/${o.handle}`;
  return { ...o, online: true, title, first, last, status, range, slug, opens, ends, shop_url: shop, url: `${cfg.site_url}/events/${slug}/` };
}).filter((o) => o.status !== "ended").sort((a, b) => (a.start < b.start ? -1 : 1));

// ---------- layout ----------
const NAV = [["/", "Home"], ["/events/", "Upcoming sales"], ["/locations/", "Locations"], ["/vip/", "VIP"], ["/faq/", "FAQ"], ["/contact/", "Contact"]];
function page({ title, desc, pathName, body, jsonld }) {
  const canonical = `${cfg.site_url}${pathName}`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} | ${esc(cfg.brand)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta name="last-updated" content="${esc(ev.synced_at)}">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld)}</script>` : ""}
<style>
:root{--orange:#FF5D29;--bordeaux:#8F1717;--beige:#CAC5B2;--ink:#1a1a1a;--muted:#6b6b6b;--line:#e5e0d8;--bg:#faf9f7}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Georgia,"Times New Roman",serif;background:var(--bg);color:var(--ink);font-size:16px;line-height:1.65}
a{color:var(--bordeaux)}
.wrap{max-width:920px;margin:0 auto;padding:0 24px}
header.site{border-bottom:3px solid var(--orange);background:#fff}
header.site .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px}
.logo{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:15px;text-decoration:none;color:var(--ink)}
nav a{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:13px;margin-left:16px;text-decoration:none;color:var(--ink)}
nav a:hover{color:var(--orange)}
main{padding:40px 0 64px}
h1{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:28px;line-height:1.25;margin-bottom:8px}
h2{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:13px;letter-spacing:.12em;text-transform:uppercase;color:var(--bordeaux);border-left:3px solid var(--orange);padding-left:10px;margin:36px 0 16px}
h3{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:17px;margin-bottom:4px}
p{margin-bottom:12px}
ul{margin:0 0 12px 20px}
.lede{color:var(--muted);margin-bottom:24px}
.card{background:#fff;border:1px solid var(--line);border-radius:6px;padding:18px 20px;margin-bottom:14px}
.card a.title{text-decoration:none;color:var(--ink)}
.meta{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:13px;color:var(--muted)}
.badge{display:inline-block;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:2px 8px;border-radius:2px;margin-right:8px;color:#fff;background:#555}
.badge.happening-now{background:var(--orange)}.badge.upcoming{background:var(--bordeaux)}
.vip{background:#fff7f2;border-left:4px solid var(--orange);padding:12px 16px;margin:16px 0;border-radius:4px}
.qa{border-bottom:1px solid var(--line);padding:16px 0}.qa:last-child{border-bottom:none}
.qa h3{font-size:15px}
table{border-collapse:collapse;width:100%;margin-bottom:12px;font-size:15px}
td,th{border-bottom:1px solid var(--line);padding:8px 6px;text-align:left;vertical-align:top}
th{font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
footer{border-top:2px solid var(--orange);padding:20px 0 40px;font-family:"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:12px;color:var(--muted)}
</style>
</head>
<body>
<header class="site"><div class="wrap"><a class="logo" href="/">${esc(cfg.brand)}</a><nav>${NAV.map(([h, l]) => `<a href="${h}">${l}</a>`).join("")}</nav></div></header>
<main><div class="wrap">
${body}
</div></main>
<footer><div class="wrap">${esc(cfg.brand)} customer information. Event data last synced ${esc(ev.synced_at.slice(0, 10))}. Contact: ${esc(cfg.email)}, ${esc(cfg.phone)} (${esc(cfg.support_hours)}). Main website: <a href="${cfg.website}">${cfg.website.replace("https://", "")}</a></div></footer>
</body>
</html>`;
}

function eventCard(e) {
  return `<div class="card">
<span class="badge ${e.status}">${STATUS_LABEL[e.status]}</span><span class="meta">${esc(e.range)}</span>
<h3><a class="title" href="/events/${e.slug}/">${esc(e.title)}, ${esc(e.city)}</a></h3>
<div class="meta">${esc(e.loc.address)}</div>
${e.vip_preview ? `<div class="meta">VIP preview: ${esc(longDate(e.vip_preview.date))}, ${time(e.vip_preview.start)} to ${time(e.vip_preview.end)} ${e.timezone}</div>` : ""}
</div>`;
}

function onlineCard(o) {
  return `<div class="card">
<span class="badge ${o.status}">${STATUS_LABEL[o.status]}</span><span class="meta">${esc(o.range)} · Online</span>
<h3><a class="title" href="/events/${o.slug}/">${esc(o.title)}</a></h3>
<div class="meta">Opens ${esc(o.opens)}. Ends ${esc(o.ends)}.</div>
<div class="meta"><a href="${esc(o.shop_url)}">Shop on eclipsesamplesales.com</a></div>
</div>`;
}

function onlineJsonLd(o) {
  return {
    "@context": "https://schema.org", "@type": "Event",
    name: o.title, description: o.summary,
    startDate: new Date(o.start).toISOString(), endDate: new Date(o.end).toISOString(),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    location: { "@type": "VirtualLocation", url: o.shop_url },
    organizer: { "@type": "Organization", name: cfg.brand, url: cfg.website },
    url: o.url
  };
}

function eventJsonLd(e) {
  return {
    "@context": "https://schema.org", "@type": "Event",
    name: `${e.title}, ${e.city}`, description: e.summary,
    startDate: `${e.first}T${e.days[0].start}:00${TZ_OFFSET[e.timezone] || ""}`,
    endDate: `${e.last}T${e.days[e.days.length - 1].end}:00${TZ_OFFSET[e.timezone] || ""}`,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    isAccessibleForFree: true,
    location: { "@type": "Place", name: e.loc.name, address: e.loc.address },
    organizer: { "@type": "Organization", name: cfg.brand, url: cfg.website },
    url: e.url,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD", url: e.rsvp_url, availability: "https://schema.org/InStock" }
  };
}

// ---------- pages ----------
const files = {};
const add = (p, html) => { files[p] = html; };
const r = cfg.standard_event_rules;

// Home
add("/", page({
  title: "Customer information", pathName: "/",
  desc: `Upcoming ${cfg.brand} sales, VIP previews, locations and customer FAQ.`,
  body: `<h1>${esc(cfg.brand)}: customer information</h1>
<p class="lede">Official, up-to-date information on upcoming sales, VIP previews, locations, orders and policies. Event information is synced daily from our event listings. Today: ${esc(longDate(TODAY))}, ${year(TODAY)}.</p>
<h2>Happening now</h2>
${[...events.filter((e) => e.status === "happening-now").map(eventCard), ...online.filter((o) => o.status === "happening-now").map(onlineCard)].join("") || "<p>No sale is open today.</p>"}
<h2>Coming up</h2>
${[...events.filter((e) => e.status === "upcoming").map(eventCard), ...online.filter((o) => o.status === "upcoming").map(onlineCard)].join("") || "<p>No upcoming sale has been announced yet. Join the mailing list at eclipsesamplesales.com to hear first.</p>"}
<h2>Quick answers</h2>
<ul>
<li>Entry is free. RSVP for priority access; walk-ins welcome as space allows.</li>
<li>VIP membership: ${esc(cfg.vip_price)}. VIP previews, skip-the-line entry, 5% cashback online and in store. <a href="/vip/">Details</a></li>
<li>In store: cards and mobile pay only, no cash. All sales final.</li>
<li>Online orders ship from the brand, within 2 to 3 weeks at the latest. <a href="/faq/online-orders/">Orders FAQ</a></li>
</ul>`
}));

// Events index
add("/events/", page({
  title: "Upcoming sales", pathName: "/events/",
  desc: `Dates, daily hours, addresses and VIP previews for every upcoming ${cfg.brand} sale.`,
  body: `<h1>Upcoming sales</h1>
<p class="lede">Every announced sale, in store and online, synced daily. In-store sales show dates, daily hours, address and VIP preview. If you are looking for a sale that is not listed, check <a href="${cfg.website}">eclipsesamplesales.com</a> or contact us. Last synced ${esc(ev.synced_at.slice(0, 10))}.</p>
<h2>In-store sales</h2>
${events.map(eventCard).join("") || "<p>No in-store sale is currently announced.</p>"}
<h2>Online sales</h2>
${online.map(onlineCard).join("") || "<p>No online sale is currently announced.</p>"}
<h2>By city</h2>
<table><tr><th>City</th><th>Sale</th><th>Dates</th></tr>
${events.map((e) => `<tr><td>${esc(e.city)}</td><td><a href="/events/${e.slug}/">${esc(e.title)}</a></td><td>${esc(e.range)}</td></tr>`).join("")}
${online.map((o) => `<tr><td>Online</td><td><a href="/events/${o.slug}/">${esc(o.title)}</a></td><td>${esc(o.range)}</td></tr>`).join("")}
</table>`
}));

// Event pages
for (const e of events) {
  const hours = hoursLines(e.days, e.timezone);
  add(`/events/${e.slug}/`, page({
    title: `${e.title}, ${e.city} (${e.range})`, pathName: `/events/${e.slug}/`, jsonld: eventJsonLd(e),
    desc: `${e.title} in ${e.city}, ${e.range}. Address, daily hours, VIP preview and admission.`,
    body: `<span class="badge ${e.status}">${STATUS_LABEL[e.status]}</span>
<h1>${esc(e.title)}, ${esc(e.city)}</h1>
<p class="lede">${esc(e.summary)}</p>
<h2>When</h2>
<ul>${hours.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>
<p class="meta">All times are ${TZ_FULL[e.timezone] || e.timezone} time (${e.timezone}).</p>
${e.vip_preview ? `<div class="vip"><strong>VIP preview:</strong> ${esc(longDate(e.vip_preview.date))}, ${time(e.vip_preview.start)} to ${time(e.vip_preview.end)} ${e.timezone}. Reserved for Eclipse VIP members and invited guests. VIP members receive their private access link by email. Not a member yet? <a href="/vip/">Join the VIP program</a>.</div>` : `<p class="meta">${e.vip_preview_none ? "There is no VIP preview for this sale." : "No VIP preview has been announced for this sale yet."} VIP members skip the line during public hours.</p>`}
<h2>Where</h2>
<p><strong>${esc(e.loc.name)}</strong><br>${esc(e.loc.address)}</p>
<h2>What to expect</h2>
<ul>${e.categories.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>
<h2>Admission</h2>
<p>${esc(r.admission)}</p>
<p><a href="${esc(e.rsvp_url)}">RSVP for free priority access</a></p>
<h2>Good to know</h2>
<ul>${[...r.good_to_know, ...e.notes].map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
<h2>Payment and policies</h2>
<ul><li>${esc(r.payment)}</li><li>${esc(r.policy)}</li></ul>`
  }));
}

// Online sale pages
for (const o of online) {
  add(`/events/${o.slug}/`, page({
    title: `${o.title} (${o.range})`, pathName: `/events/${o.slug}/`, jsonld: onlineJsonLd(o),
    desc: `${o.title} on eclipsesamplesales.com, ${o.range}. Opening and closing times.`,
    body: `<span class="badge ${o.status}">${STATUS_LABEL[o.status]}</span>
<h1>${esc(o.title)}</h1>
<p class="lede">${esc(o.summary)}</p>
<h2>When</h2>
<ul><li>Opens ${esc(o.opens)}</li><li>Ends ${esc(o.ends)}</li></ul>
<p class="meta">Online only, there is no in-store event for this sale.</p>
<h2>Where</h2>
<p><a href="${esc(o.shop_url)}">Shop the sale on eclipsesamplesales.com</a></p>
<h2>Good to know</h2>
<ul><li>Limited quantities, while supplies last.</li><li>VIP members earn their 5% cashback on online orders. <a href="/vip/">VIP program</a></li><li>Shipping, returns and order questions: see the <a href="/faq/online-orders/">online orders FAQ</a> or write to ${esc(cfg.email)}.</li></ul>`
  }));
}

// Locations
add("/locations/", page({
  title: "Locations", pathName: "/locations/",
  desc: `Addresses of current ${cfg.brand} sale locations and cities served.`,
  body: `<h1>Locations</h1>
<p class="lede">Eclipse runs rotating sample sales. The address of each sale is always on its event page.</p>
${cfg.locations.map((l) => {
    const here = events.filter((e) => e.location_id === l.id);
    return `<div class="card"><h3>${esc(l.name)}</h3><div>${esc(l.address)}</div><p class="meta">${esc(l.note)}</p>
${here.length ? `<div class="meta">Sales here: ${here.map((e) => `<a href="/events/${e.slug}/">${esc(e.title)} (${esc(e.range)})</a>`).join(", ")}</div>` : `<div class="meta">No sale currently announced at this location.</div>`}</div>`;
  }).join("")}
<h2>Cities served</h2>
<p>${esc(cfg.cities_served.join(", "))}.</p>`
}));

// VIP
add("/vip/", page({
  title: "VIP membership", pathName: "/vip/",
  desc: `Eclipse VIP membership: price, VIP previews, skip-the-line entry and cashback.`,
  body: `<h1>VIP membership</h1>
<p class="lede">${esc(cfg.vip_price)}. Join at <a href="${esc(cfg.vip_url)}">${esc(cfg.vip_url.replace("https://", ""))}</a>.</p>
<h2>Benefits</h2>
<ul><li>VIP previews before most sales open to the public, usually the evening before opening day</li><li>Skip-the-line entry at in-store sales, subject to venue capacity</li><li>5% cashback on eligible online and in-store purchases, to use on future orders</li><li>Additional members-only promotions</li></ul>
<h2>Upcoming VIP previews</h2>
${events.filter((e) => e.vip_preview && e.vip_preview.date >= TODAY).map((e) => `<div class="card"><h3>${esc(e.title)}, ${esc(e.city)}</h3><div>${esc(longDate(e.vip_preview.date))}, ${time(e.vip_preview.start)} to ${time(e.vip_preview.end)} ${e.timezone}</div><div class="meta">${esc(e.loc.address)}. Public sale: ${esc(e.range)}.</div></div>`).join("") || "<p>No VIP preview currently announced.</p>"}
<p>VIP members receive their private preview access link by email. The link is personal to members and is not published.</p>
${faq.categories.find((c) => c.id === "admission").items.map((i) => `<div class="qa"><h3>${esc(i.q)}</h3><p>${esc(i.a)}</p></div>`).join("")}`
}));

// FAQ index + category pages
add("/faq/", page({
  title: "FAQ", pathName: "/faq/",
  desc: `Answers to common questions about ${cfg.brand} sales, orders, returns and VIP.`,
  body: `<h1>Frequently asked questions</h1>
${faq.categories.map((c) => `<h2><a href="/faq/${c.id}/">${esc(c.title)}</a></h2>${c.items.map((i) => `<div class="qa"><h3>${esc(i.q)}</h3><p>${esc(i.a)}</p></div>`).join("")}`).join("")}`
}));
for (const c of faq.categories) {
  add(`/faq/${c.id}/`, page({
    title: c.title, pathName: `/faq/${c.id}/`, desc: `${c.title}: answers from ${cfg.brand}.`,
    jsonld: { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: c.items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })) },
    body: `<h1>${esc(c.title)}</h1>${c.items.map((i) => `<div class="qa"><h3>${esc(i.q)}</h3><p>${esc(i.a)}</p></div>`).join("")}`
  }));
}

// Contact
add("/contact/", page({
  title: "Contact", pathName: "/contact/", desc: `How to contact ${cfg.brand} customer service.`,
  body: `<h1>Contact</h1>
<p>Email: <a href="mailto:${cfg.email}">${esc(cfg.email)}</a><br>Phone and text: ${esc(cfg.phone)}<br>Hours: ${esc(cfg.support_hours)}</p>
<p>Instagram and TikTok: ${esc(cfg.instagram)}. Facebook: ${esc(cfg.facebook)}.</p>
${faq.categories.find((c) => c.id === "contact").items.map((i) => `<div class="qa"><h3>${esc(i.q)}</h3><p>${esc(i.a)}</p></div>`).join("")}`
}));

// ---------- write site ----------
fs.rmSync(OUT, { recursive: true, force: true });
for (const [p, html] of Object.entries(files)) {
  const f = path.join(OUT, p, "index.html");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, html);
}
const lastmod = ev.synced_at.slice(0, 10);
fs.writeFileSync(path.join(OUT, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${Object.keys(files).map((p) => `<url><loc>${cfg.site_url}${p}</loc><lastmod>${lastmod}</lastmod></url>`).join("\n")}
</urlset>
`);
fs.writeFileSync(path.join(OUT, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${cfg.site_url}/sitemap.xml\n`);
fs.writeFileSync(path.join(OUT, "llms.txt"), `# ${cfg.brand}\n\n> Official customer information: upcoming sample sales, VIP previews, locations and FAQ. Updated daily.\n\n${Object.keys(files).map((p) => `- ${cfg.site_url}${p}`).join("\n")}\n`);

// ---------- Klaviyo snippets ----------
const snippets = events.map((e) => ({
  title: `Live event: ${e.title}, ${e.city} (${e.range})`,
  content: [
    `${e.title} in ${e.city}, hosted by ${cfg.brand}. Status: ${STATUS_LABEL[e.status]}.`,
    `Address: ${e.loc.name}, ${e.loc.address}.`,
    `Public sale hours (${TZ_FULL[e.timezone] || e.timezone} time): ${hoursLines(e.days, e.timezone).join("; ")}.`,
    e.vip_preview ? `VIP preview: ${longDate(e.vip_preview.date)}, ${time(e.vip_preview.start)} to ${time(e.vip_preview.end)} ${e.timezone}, for Eclipse VIP members and invited guests. VIP members receive their private access link by email.${e.vip_preview.rsvp_url ? ` VIP RSVP link (share ONLY with a shopper verified as an active VIP member, Shopify tag 'EXM: VIP: Active'): ${e.vip_preview.rsvp_url}` : ""}` : `${e.vip_preview_none ? "There is no VIP preview for this sale." : "No VIP preview has been announced for this sale yet."} VIP members skip the line during public hours.`,
    `What to expect: ${e.categories.join("; ")}.`,
    `Admission: ${r.admission} Free RSVP (always share this exact link): ${e.rsvp_url}`,
    `Good to know: ${[...r.good_to_know, ...e.notes].join(" ")}`,
    `Payment: ${r.payment} ${r.policy}`,
    `Event page: ${e.url}`
  ].join("\n")
}));
for (const o of online) snippets.push({
  title: `Live event: ${o.title} (${o.range})`,
  content: [
    `${o.title}, hosted by ${cfg.brand} on eclipsesamplesales.com. Online only, no in-store event. Status: ${STATUS_LABEL[o.status]}.`,
    `Online sale hours: opens ${o.opens}, ends ${o.ends}.`,
    `What to expect: ${o.summary}`,
    `Shop the sale: ${o.shop_url}`,
    `Good to know: Limited quantities, while supplies last. VIP members earn their 5% cashback on online orders. For shipping, returns or order questions, see the online orders FAQ or write to ${cfg.email}.`
  ].join("\n")
});
const byCity = {};
for (const e of events) (byCity[e.city] ||= []).push(`${e.title} (${e.range}${e.vip_preview ? `, VIP preview ${shortDate(e.vip_preview.date)} ${time(e.vip_preview.start)} to ${time(e.vip_preview.end)} ${e.timezone}` : ""}) at ${e.loc.address}`);
snippets.push({
  title: "Live event: Upcoming sales by city (overview)",
  content: `Announced Eclipse sales as of ${longDate(TODAY)}, ${year(TODAY)}, in store and online, refreshed every morning from eclipsesamplesales.com and Eventbrite. If a shopper asks about a brand or sale that is not listed here, do not say it has not been announced: first check the website knowledge for a page at eclipsesamplesales.com/pages/sale-event/. If you still find nothing, say you don't have the dates yet, point to eclipsesamplesales.com and the newsletter, and offer to pass the question to the team. Never invent a date or time.\n` +
    `Online sales: ${online.map((o) => `${o.brand} (opens ${o.opens}, ends ${o.ends}) ${o.shop_url}`).join("; ") || "none announced right now"}.\n` +
    Object.entries(byCity).map(([c, l]) => `${c}: ${l.join("; ")}.`).join("\n") +
    `\nFull list: ${cfg.site_url}/events/`
});
fs.writeFileSync(path.join(ROOT, "klaviyo-snippets.json"), JSON.stringify({ generated_for: TODAY, folder: "Live events (auto)", snippets }, null, 2));

console.log(`Built ${Object.keys(files).length} pages, ${snippets.length} Klaviyo snippets for ${TODAY}. Events: ${[...events, ...online].map((e) => `${e.slug} [${e.status}]`).join(", ")}`);
