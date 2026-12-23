// GymTracker - widget iPhone pour l'app Scriptable.
// Nom du script dans Scriptable : GymTracker (exactement).
// Une fois relié (bouton "Relier le widget iPhone"), le widget lit seul le résumé sur le Worker.

const KEY = 'gymtracker_widget_v1';
const TOKEN_KEY = 'gymtracker_widget_token';
// URL en dur : un lien scriptable:// ne doit pas pouvoir rediriger le token ailleurs.
const RELAY = 'https://gymtracker-summary.testgymtrack.workers.dev/summary';
const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// Toute page peut appeler une URL scriptable:// : on ne garde que ce qui a la forme attendue.
function clean(x) {
  if (!x || x.v !== 1 || !Array.isArray(x.d) || !Array.isArray(x.g) || !Array.isArray(x.h)) return null;
  const txt = (s) => String(s == null ? '' : s).slice(0, 60);
  return {
    v: 1,
    p: txt(x.p),
    d: x.d.slice(0, 14).map((n) => (Number.isInteger(n) && n >= 0 && n < 7 ? n : -1)),
    g: x.g.slice(0, 14).map(txt),
    h: x.h.slice(0, 60).filter((e) => Array.isArray(e) && Number.isFinite(e[0])).map((e) => [e[0], Number.isInteger(e[1]) ? e[1] : -1]),
    n: Number.isInteger(x.n) ? x.n : 0,
    at: Date.now(),
  };
}

// Recalculé à chaque affichage : le widget reste juste après minuit et le lundi sans renvoi.
function plan(data, now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const wd = (today.getDay() + 6) % 7;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - wd);
  const nextMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7);
  const week = data.h.filter((e) => e[0] >= monday.getTime() && e[0] < nextMonday.getTime());
  const doneIdx = new Set(week.map((e) => e[1]));
  const trained = new Set(week.map((e) => (new Date(e[0]).getDay() + 6) % 7));
  const out = { done: week.length, target: data.d.length, trained, planned: new Set(data.d), today: wd, next: null };
  if (data.d.length && data.d.every((n) => n >= 0)) {
    for (let i = 0; i < 14; i++) {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      const k = data.d.indexOf((date.getDay() + 6) % 7);
      if (k >= 0 && !(date < nextMonday && doneIdx.has(k))) {
        out.next = {
          when: i === 0 ? "Aujourd'hui" : i === 1 ? 'Demain' : DAYS[(date.getDay() + 6) % 7],
          date: date.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }),
          what: data.g[k] || '',
        };
        break;
      }
    }
  } else if (data.d.length) {
    out.next = { when: 'Jour libre', date: '', what: data.g[data.n] || '' };
  }
  return out;
}

function load() {
  try { return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null; } catch (e) { return null; }
}

// Ligne d'état affichée en bas du widget, pour diagnostiquer sans console.
let status = 'NON RELIÉ : touche « Relier » dans l’app';
const hhmm = () => new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

function render(data, family) {
  const white = new Color('#f6f7fb'), grey = new Color('#8d9096'), green = new Color('#3ee0a1'), blue = new Color('#5ec8ff');
  const w = new ListWidget();
  w.backgroundColor = new Color('#06070b');
  w.setPadding(14, 14, 14, 14);
  const line = (parent, s, font, color) => {
    const t = parent.addText(s);
    t.font = font;
    t.textColor = color;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.6;
    return t;
  };
  if (!data) {
    line(w, 'GymTracker', Font.boldSystemFont(16), white);
    w.addSpacer(6);
    const t = line(w, "Ouvre l'app et touche « Relier le widget iPhone ».", Font.systemFont(12), grey);
    t.lineLimit = 4;
    return w;
  }
  const p = plan(data, new Date());
  line(w, p.done + (p.target ? ' / ' + p.target : '') + ' séance' + (Math.max(p.done, p.target) > 1 ? 's' : ''), Font.boldSystemFont(family === 'small' ? 20 : 24), white);
  line(w, 'cette semaine', Font.systemFont(11), grey);
  w.addSpacer(8);
  const row = w.addStack();
  row.spacing = family === 'small' ? 4 : 14;
  ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach((letter, i) => {
    const done = p.trained.has(i);
    const planned = !done && p.planned.has(i) && i >= p.today;
    const col = row.addStack();
    col.layoutVertically();
    line(col, letter, i === p.today ? Font.boldSystemFont(11) : Font.systemFont(11), i === p.today ? white : grey);
    line(col, done ? '●' : planned ? '○' : '·', Font.systemFont(13), done ? green : planned ? blue : grey);
  });
  w.addSpacer(8);
  if (p.next) {
    line(w, p.next.when + (p.next.date ? ' · ' + p.next.date : ''), Font.semiboldSystemFont(14), white);
    line(w, p.next.what, Font.systemFont(12), grey);
  }
  w.addSpacer(4);
  line(w, status, Font.systemFont(9), grey);
  return w;
}

function save(x) {
  const data = clean(x);
  if (data) Keychain.set(KEY, JSON.stringify(data));
}

// Lit le résumé sur le Worker ; hors ligne ou en erreur, on garde le dernier reçu.
async function refresh() {
  if (!Keychain.contains(TOKEN_KEY)) return;
  try {
    const req = new Request(RELAY);
    req.headers = { authorization: 'Bearer ' + Keychain.get(TOKEN_KEY) };
    req.timeoutInterval = 10;
    const body = await req.loadJSON();
    const code = req.response.statusCode;
    if (code === 200) save(body);
    status = code === 200 ? 'Auto OK, lu à ' + hhmm() : 'Erreur serveur ' + code + ' à ' + hhmm();
  } catch (e) {
    status = 'Serveur injoignable à ' + hhmm();
    console.log('Synchro impossible : ' + e);
  }
}

const query = args.queryParameters || {};
if (/^[0-9a-f]{64}$/.test(query.t || '')) Keychain.set(TOKEN_KEY, query.t);
if (query.d) {
  // Appairage : le lien contient déjà le résumé, le serveur peut avoir quelques secondes de retard.
  let parsed = null;
  try { parsed = JSON.parse(query.d); } catch (e) {
    try { parsed = JSON.parse(decodeURIComponent(query.d)); } catch (e2) { parsed = null; }
  }
  save(parsed);
  status = Keychain.contains(TOKEN_KEY) ? 'Relié à ' + hhmm() : 'NON RELIÉ : app pas à jour';
} else {
  await refresh();
}

const widget = render(load(), config.widgetFamily || 'medium');
// Souhait seulement : iOS décide du moment réel du rafraîchissement.
widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
