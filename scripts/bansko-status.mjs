// Reads the live lift and slope status from the official Bansko ski site and writes it as JSON
// for the trip page (the site sends no CORS headers, so the browser cannot read it directly).
// Usage: node scripts/bansko-status.mjs <output.json> [previous-status-url]
// Never fails the build. It tries the site a few times; if it still cannot read it, it keeps the
// last published status (from previous-status-url) so the page shows that, with its age.
// Only when there is nothing to keep does it write {"ok":false,...}, and the page says so.
import { writeFileSync } from 'node:fs';

const URL = 'https://www.banskoski.com/en/page/lifts-and-ski-slopes';
const out = process.argv[2] || 'status.json';
const previous = process.argv[3];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/\s+/g, ' ').trim();

function rows(block) {
  const list = [];
  const re = /<span class="title">([\s\S]*?)<\/span>\s*<span class="status">[\s\S]*?icons\/(open|close)\.png/g;
  let m;
  while ((m = re.exec(block))) list.push({ name: text(m[1]), open: m[2] === 'open' });
  return list;
}

async function page() {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(URL, { headers: { 'User-Agent': 'Mozilla/5.0 (trip page status reader)' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      last = e;
      console.log(`attempt ${i + 1} failed:`, e.message, e.cause?.code || e.cause?.message || '');
      await sleep(5000 * (i + 1));
    }
  }
  throw last;
}

async function main() {
  const html = await page();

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

main().catch(async (e) => {
  console.log('status unavailable:', e.message || e);
  if (previous) {
    try {
      const res = await fetch(previous, { signal: AbortSignal.timeout(20000) });
      const old = await res.json();
      if (old.ok) {
        writeFileSync(out, JSON.stringify(old, null, 1));
        console.log('kept the last published status from', old.fetched);
        return;
      }
    } catch (e2) {
      console.log('no previous status to keep:', e2.message || e2);
    }
  }
  writeFileSync(out, JSON.stringify({ ok: false, fetched: new Date().toISOString(), error: String(e.message || e) }));
});
