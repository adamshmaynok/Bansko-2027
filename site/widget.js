// Bansko 2027 home-screen widget for the Scriptable app (iPhone).
// Shows the countdown (or the trip day), open lifts, snow depth and the temperature at the top.
// Tapping the widget opens the trip site.
const SITE = 'https://adamshmaynok.github.io/Bansko-2027/';
const DAY1 = new Date('2027-01-06T00:00:00+02:00');
const HOME = new Date('2027-01-11T14:00:00+02:00');
const ISO = s => '⁦' + s + '⁩'; // keeps numbers like -4° in the right order inside Hebrew text

async function json(url) {
  try { const r = new Request(url); r.timeoutInterval = 10; return await r.loadJSON(); } catch (e) { return null; }
}

const [st, wx] = await Promise.all([
  json(SITE + 'status.json?' + Date.now()),
  json('https://api.open-meteo.com/v1/forecast?latitude=41.778&longitude=23.432&elevation=2500&current=temperature_2m,wind_speed_10m&timezone=Europe%2FSofia'),
]);

const small = config.widgetFamily === 'small';
const w = new ListWidget();
w.url = SITE;
w.setPadding(14, 16, 14, 16);
w.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
const bg = new LinearGradient();
bg.colors = [new Color('#0b3d91'), new Color('#1e88e5')];
bg.locations = [0, 1];
w.backgroundGradient = bg;

function line(text, size, bold, alpha) {
  const t = w.addText(text);
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = new Color('#ffffff', alpha || 1);
  t.rightAlignText();
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

const now = new Date();
let big, sub;
if (now < DAY1) {
  const days = Math.floor((DAY1 - now) / 864e5); // same count as the site's timer
  big = days === 0 ? 'מחר טסים!' : days === 1 ? 'יום אחד' : `${ISO(days)} ימים`;
  sub = days === 0 ? 'נתב״ג, טרמינל 3' : 'לבנסקו';
} else if (now < HOME) {
  big = `יום ${ISO(Math.min(6, Math.floor((now - DAY1) / 864e5) + 1))} מתוך 6`;
  sub = 'בבנסקו';
} else {
  big = 'חזרנו';
  sub = 'עד הפעם הבאה';
}

line('בנסקו 2027 🏔️', 13, true, 0.85);
w.addSpacer(2);
line(big, small ? 28 : 32, true);
line(sub, 13, false, 0.8);
w.addSpacer();

if (st && st.ok && Array.isArray(st.lifts)) {
  const open = st.lifts.filter(l => l.open).length;
  line(`🚡 ${ISO(open + '/' + st.lifts.length)} מעליות · ❄️ ${ISO(st.snowCm ?? '–')} ס״מ`, 12);
  if (!small && Array.isArray(st.slopes)) {
    line(`⛷️ ${ISO(st.slopes.filter(s => s.open).length + '/' + st.slopes.length)} מסלולים פתוחים`, 12, false, 0.9);
  }
}
if (wx && wx.current) {
  const temp = Math.round(wx.current.temperature_2m), wind = Math.round(wx.current.wind_speed_10m);
  line(small ? `🌡️ ${ISO(temp + '°')} בפסגה` : `🌡️ ${ISO(temp + '°')} בפסגה · 💨 ${ISO(wind)} קמ״ש`, 12, false, 0.9);
}

if (config.runsInWidget) Script.setWidget(w);
else await w.presentMedium();
Script.complete();
