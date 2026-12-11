// Reads the live lift and slope status from the official Bansko ski site and writes it as JSON
// for the trip page (the site sends no CORS headers, so the browser cannot read it directly).
// Usage: node scripts/bansko-status.mjs <output.json>
// Never fails the build: on any problem it writes {"ok":false,...} and the page says so.
import { writeFileSync } from 'node:fs';

const URL = 'https://www.banskoski.com/en/page/lifts-and-ski-slopes';
const out = process.argv[2] || 'status.json';

const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/\s+/g, ' ').trim();

function rows(block) {
  const list = [];
  const re = /<span class="title">([\s\S]*?)<\/span>\s*<span class="status">[\s\S]*?icons\/(open|close)\.png/g;
  let m;
  while ((m = re.exec(block))) list.push({ name: text(m[1]), open: m[2] === 'open' });
  return list;
}

async function main() {
  const res = await fetch(URL, { headers: { 'User-Agent': 'Mozilla/5.0 (trip page status reader)' }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  const menuStart = html.indexOf('<nav class="megamenu">');
  const hoursAt = html.indexOf('Working hours', menuStart);
  const menu = menuStart >= 0 ? html.slice(menuStart, hoursAt > menuStart ? hoursAt + 1500 : undefined) : html;
  const liftsAt = menu.search(/<h3>\s*Ski lifts\s*<\/h3>/i);
  const slopesAt = menu.search(/<h3>\s*Ski (slopes|runs)\s*<\/h3>/i);
  const lifts = rows(liftsAt >= 0 ? menu.slice(liftsAt, slopesAt > liftsAt ? slopesAt : undefined) : '');
  const slopes = rows(slopesAt >= 0 ? menu.slice(slopesAt) : '');

  const snow = html.match(/class="snow-btn"[\s\S]*?<span>\s*(\d+)\s*<\/span>\s*<span>\s*cm/i);
  const notice = html.match(/<div class="marquee">([\s\S]*?)<\/div>/i);
  const hours = menu.match(/Working hours:([\s\S]*?)<\/div>/i);

  if (!lifts.length && !slopes.length) throw new Error('status list not found on the page');
  const data = {
    ok: true,
    fetched: new Date().toISOString(),
    source: URL,
    snowCm: snow ? Number(snow[1]) : null,
    notice: notice ? text(notice[1]) : '',
    hours: hours ? text(hours[1]) : '',
    lifts,
    slopes,
  };
  writeFileSync(out, JSON.stringify(data, null, 1));
  console.log(`status: ${lifts.filter((l) => l.open).length}/${lifts.length} lifts, ${slopes.filter((s) => s.open).length}/${slopes.length} slopes open, snow ${data.snowCm} cm`);
}

main().catch((e) => {
  writeFileSync(out, JSON.stringify({ ok: false, fetched: new Date().toISOString(), error: String(e.message || e) }));
  console.log('status unavailable:', e.message || e);
});
