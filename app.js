'use strict';

/* ---------- Daten ---------- */
const KEY = 'haushaltsbuch.v1';
const DEFAULTS = {
  entries: [],          // {id, type:'in'|'out', amount (Cent), cat, note, date:'YYYY-MM-DD'}
  budget: 0,            // Cent, 0 = aus
  catsOut: ['Wohnen', 'Lebensmittel', 'Versicherung', 'Handy', 'Fitness', 'TV', 'Social Media', 'Motorrad',
    'Hobbys', 'Shoppen', 'Mobilität', 'Freizeit', 'Kleidung', 'Gesundheit', 'Verträge', 'Sonstiges'],
  catsIn: ['Besoldung', 'TG', 'Kindergeld', 'Sonstiges'],
  recurring: [],        // {id, type, amount, cat, note, day (1-31), last:'YYYY-MM' (zuletzt eingetragen)}
};

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.entries)) return { ...structuredClone(DEFAULTS), ...d };
  } catch (_) {}
  return { ...structuredClone(DEFAULTS), v: 2 };
}
let db = load();

// Bestehende Daten auf neue Versionen anheben (läuft nur einmal)
function migrate() {
  const v = db.v || 1;
  if (v < 2) {
    // Gehalt → Besoldung
    db.catsIn = db.catsIn.map((c) => (c === 'Gehalt' ? 'Besoldung' : c));
    for (const x of [...db.entries, ...db.recurring])
      if (x.type === 'in' && x.cat === 'Gehalt') x.cat = 'Besoldung';
    const addCats = (list, extra) => {
      const i = list.includes('Sonstiges') ? list.indexOf('Sonstiges') : list.length;
      list.splice(i, 0, ...extra.filter((c) => !list.includes(c)));
    };
    addCats(db.catsIn, ['TG']);
    addCats(db.catsOut, ['Versicherung', 'Handy', 'Fitness', 'TV', 'Social Media', 'Motorrad', 'Hobbys', 'Shoppen']);
    // Alles läuft jetzt zum 1. des Monats
    for (const r of db.recurring) r.day = 1;
    db.v = 2;
    localStorage.setItem(KEY, JSON.stringify(db));
  }
}
migrate();
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }

// Bitte iOS, die Daten nicht automatisch zu löschen
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------- Helfer ---------- */
const $ = (s) => document.querySelector(s);
const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const fmt = (cent) => eur.format(cent / 100);
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function parseAmount(str) {
  // akzeptiert "12,50", "12.50", "1.234,56", "1234"
  let s = String(str).trim().replace(/[€\s]/g, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const v = Math.round(parseFloat(s) * 100);
  return Number.isFinite(v) ? v : NaN;
}
function centsToInput(c) { return (c / 100).toFixed(2).replace('.', ','); }

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2200);
}

/* ---------- Wiederkehrende Buchungen ---------- */
const nextMonth = (ym) => { let [y, m] = ym.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${pad(m)}`; };
function dueDate(ym, day) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();           // z. B. 31. → 28./29. Februar
  return `${ym}-${pad(Math.min(day, last))}`;
}
// Trägt alle fälligen Monate seit dem letzten Eintrag nach (auch wenn die App länger nicht geöffnet war)
function applyRecurring() {
  const today = isoDate(new Date());
  let added = 0;
  for (const r of db.recurring) {
    let ym = nextMonth(r.last);
    while (dueDate(ym, r.day) <= today) {
      db.entries.push({ id: uid(), type: r.type, amount: r.amount, cat: r.cat, note: r.note,
        date: dueDate(ym, r.day), recId: r.id });
      r.last = ym; added++;
      ym = nextMonth(ym);
    }
  }
  if (added) save();
  return added;
}

/* ---------- Monat ---------- */
const now = new Date();
let cur = { y: now.getFullYear(), m: now.getMonth() }; // m: 0-11
const monthKey = () => `${cur.y}-${pad(cur.m + 1)}`;
const monthName = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
const dayName = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

$('#prev').onclick = () => { cur.m--; if (cur.m < 0) { cur.m = 11; cur.y--; } render(); };
$('#next').onclick = () => { cur.m++; if (cur.m > 11) { cur.m = 0; cur.y++; } render(); };

/* ---------- Anzeige ---------- */
function render() {
  $('#monthLabel').textContent = monthName.format(new Date(cur.y, cur.m, 1));
  const list = db.entries.filter((e) => e.date.startsWith(monthKey()));

  let sumIn = 0, sumOut = 0;
  const byCat = {};
  for (const e of list) {
    if (e.type === 'in') sumIn += e.amount;
    else { sumOut += e.amount; byCat[e.cat] = (byCat[e.cat] || 0) + e.amount; }
  }
  const saldo = sumIn - sumOut;
  $('#saldo').textContent = fmt(saldo);
  $('#saldo').classList.toggle('neg', saldo < 0);
  $('#sumIn').textContent = fmt(sumIn);
  $('#sumOut').textContent = fmt(sumOut);

  // Budget
  const bb = $('#budgetBox');
  if (db.budget > 0) {
    bb.hidden = false;
    const rest = db.budget - sumOut;
    $('#budgetText').textContent = rest >= 0
      ? `noch ${fmt(rest)} von ${fmt(db.budget)}`
      : `${fmt(-rest)} überzogen`;
    const bar = $('#budgetBar');
    bar.style.width = Math.min(100, (sumOut / db.budget) * 100) + '%';
    bar.classList.toggle('over', rest < 0);
  } else bb.hidden = true;

  // Kuchendiagramm
  renderPie(byCat, sumOut);

  // Buchungsliste, nach Tag gruppiert (neueste zuerst)
  const box = $('#list');
  box.innerHTML = '';
  $('#empty').hidden = list.length > 0;
  const days = {};
  for (const e of list) (days[e.date] ||= []).push(e);
  for (const date of Object.keys(days).sort().reverse()) {
    const items = days[date];
    const daySum = items.reduce((s, e) => s + (e.type === 'in' ? e.amount : -e.amount), 0);
    const d = document.createElement('div');
    d.className = 'day';
    const [y, m, dd] = date.split('-').map(Number);
    d.innerHTML = `<div class="day-head"><span></span><span class="num"></span></div><div class="day-items"></div>`;
    d.querySelector('.day-head span').textContent = dayName.format(new Date(y, m - 1, dd));
    d.querySelector('.day-head .num').textContent = fmt(daySum);
    const wrap = d.querySelector('.day-items');
    for (const e of items) {
      const b = document.createElement('button');
      b.className = 'item';
      b.innerHTML = `<span class="dot"></span><span class="txt"><div class="cat"></div><div class="note"></div></span><span class="amt"></span>`;
      b.querySelector('.dot').textContent = (e.cat || '?').charAt(0);
      b.querySelector('.dot').classList.add(e.type);
      b.querySelector('.cat').textContent = e.cat;
      b.querySelector('.note').textContent = e.note || '';
      if (e.recId && db.recurring.some((r) => r.id === e.recId)) {
        const mk = document.createElement('span'); mk.className = 'rec-mark'; mk.textContent = '↻';
        mk.title = 'wiederkehrend'; b.querySelector('.cat').appendChild(mk);
      }
      const amt = b.querySelector('.amt');
      amt.textContent = (e.type === 'in' ? '+ ' : '− ') + fmt(e.amount);
      amt.classList.add(e.type);
      b.onclick = () => openEntry(e.type, e);
      wrap.appendChild(b);
    }
    box.appendChild(d);
  }
}

/* ---------- Kuchendiagramm ---------- */
const MAX_SLICES = 8;        // mehr Farben sind nicht gut unterscheidbar → Rest wird „Weitere“
let pieSel = null;

function renderPie(byCat, total) {
  let cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  $('#catCard').hidden = cats.length === 0;
  if (!cats.length) return;
  if (cats.length > MAX_SLICES) {
    const rest = cats.slice(MAX_SLICES - 1);
    cats = cats.slice(0, MAX_SLICES - 1);
    cats.push([`Weitere (${rest.length})`, rest.reduce((s, x) => s + x[1], 0), rest.map((x) => x[0])]);
  }
  const color = (i, name) => (name.startsWith('Weitere (') ? 'var(--s-other)' : `var(--s${i + 1})`);
  if (!cats.some(([n]) => n === pieSel)) pieSel = null;

  const svg = $('#pie'), legend = $('#legend');
  svg.innerHTML = ''; legend.innerHTML = '';
  const NS = 'http://www.w3.org/2000/svg', R = 100;
  let a0 = -Math.PI / 2;
  const items = [];

  cats.forEach(([name, val, members], i) => {
    const frac = val / total;
    let shape;
    if (cats.length === 1) {
      shape = document.createElementNS(NS, 'circle'); shape.setAttribute('r', R);
    } else {
      const a1 = a0 + frac * 2 * Math.PI;
      const p = (a) => `${(R * Math.cos(a)).toFixed(2)} ${(R * Math.sin(a)).toFixed(2)}`;
      shape = document.createElementNS(NS, 'path');
      shape.setAttribute('d', `M0 0 L${p(a0)} A${R} ${R} 0 ${frac > 0.5 ? 1 : 0} 1 ${p(a1)} Z`);
      a0 = a1;
    }
    shape.style.fill = color(i, name);
    const t = document.createElementNS(NS, 'title');
    t.textContent = `${name}: ${fmt(val)} (${Math.round(frac * 100)} %)`;
    shape.appendChild(t);
    svg.appendChild(shape);

    const li = document.createElement('li');
    li.innerHTML = '<span class="sw"></span><span class="name"></span><span class="val"></span><span class="pct"></span>';
    li.querySelector('.sw').style.background = color(i, name);
    li.querySelector('.name').textContent = name;
    if (members) li.querySelector('.name').title = members.join(', ');
    li.querySelector('.val').textContent = fmt(val);
    li.querySelector('.pct').textContent = `${Math.round(frac * 100)} %`;
    legend.appendChild(li);

    const toggle = () => { pieSel = pieSel === name ? null : name; highlight(); };
    shape.addEventListener('click', toggle);
    li.addEventListener('click', toggle);
    items.push({ name, shape, li, members });
  });

  function highlight() {
    for (const it of items) {
      const on = pieSel === it.name;
      it.shape.classList.toggle('sel', on);
      it.shape.classList.toggle('dim', pieSel !== null && !on);
      it.li.classList.toggle('sel', on);
      it.li.classList.toggle('dim', pieSel !== null && !on);
      // Bei „Weitere“ die enthaltenen Kategorien zeigen
      if (it.members) it.li.querySelector('.name').textContent = on ? it.members.join(', ') : it.name;
    }
  }
  highlight();
}

/* ---------- Eintrag-Dialog ---------- */
const dlg = $('#entryDlg');
let editing = null, fType = 'out', fCat = null;

function setType(t) {
  fType = t;
  document.querySelectorAll('.segbtn').forEach((b) => b.classList.toggle('on', b.dataset.type === t));
  const cats = t === 'in' ? db.catsIn : db.catsOut;
  if (!cats.includes(fCat)) fCat = cats[0];
  const box = $('#fCats');
  box.innerHTML = '';
  for (const c of cats) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (c === fCat ? ' on' : ''); b.textContent = c;
    b.onclick = () => { fCat = c; box.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === b)); };
    box.appendChild(b);
  }
  $('#fSave').style.background = t === 'in' ? 'var(--in)' : 'var(--out)';
}
document.querySelectorAll('.segbtn').forEach((b) => (b.onclick = () => setType(b.dataset.type)));

function openEntry(type, entry = null) {
  editing = entry;
  fCat = entry ? entry.cat : null;
  setType(entry ? entry.type : type);
  $('#fAmount').value = entry ? centsToInput(entry.amount) : '';
  $('#fNote').value = entry ? entry.note : '';
  // Neue Buchungen laufen immer zum 1. des angezeigten Monats
  $('#fDate').value = entry ? entry.date : isoDate(new Date(cur.y, cur.m, 1));
  $('#fDelete').hidden = !entry;
  $('#fRepeat').checked = false;
  $('#fRepeatRow').hidden = !!entry;
  $('#fRecHint').hidden = !(entry && entry.recId && db.recurring.some((r) => r.id === entry.recId));
  dlg.showModal();
  if (!entry) setTimeout(() => $('#fAmount').focus(), 50);
}

$('#addOut').onclick = () => openEntry('out');
$('#addIn').onclick = () => openEntry('in');
$('#fCancel').onclick = () => dlg.close();
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });

$('#entryForm').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const amount = parseAmount($('#fAmount').value);
  if (!(amount > 0)) { toast('Bitte einen Betrag eingeben'); $('#fAmount').focus(); return; }
  const date = $('#fDate').value || isoDate(new Date());
  const data = { type: fType, amount, cat: fCat, note: $('#fNote').value.trim(), date };
  if (editing) Object.assign(editing, data);
  else if ($('#fRepeat').checked) {
    const r = { id: uid(), type: data.type, amount, cat: data.cat, note: data.note,
      day: 1, last: date.slice(0, 7) };
    db.recurring.push(r);
    db.entries.push({ id: uid(), ...data, recId: r.id });
    toast('Wird jetzt jeden Monat am 1. eingetragen');
  } else db.entries.push({ id: uid(), ...data });
  save();
  dlg.close();
  // zum Monat der Buchung springen
  const [y, m] = date.split('-').map(Number);
  cur = { y, m: m - 1 };
  render();
});

$('#fDelete').onclick = () => {
  if (!editing || !confirm('Diese Buchung löschen?')) return;
  db.entries = db.entries.filter((e) => e !== editing);
  save(); dlg.close(); render();
};

/* ---------- Einstellungen ---------- */
const sdlg = $('#setDlg');
const splitCats = (s) => [...new Set(s.split(',').map((x) => x.trim()).filter(Boolean))];

$('#openSettings').onclick = () => {
  $('#sBudget').value = db.budget ? centsToInput(db.budget) : '';
  $('#sCatsOut').value = db.catsOut.join(', ');
  $('#sCatsIn').value = db.catsIn.join(', ');
  renderRecurring();
  sdlg.showModal();
};

function renderRecurring() {
  const box = $('#recList');
  box.innerHTML = '';
  if (!db.recurring.length) {
    box.innerHTML = '<p class="hint">Noch keine. Beim Eintragen einer Buchung „Jeden Monat wiederholen“ einschalten.</p>';
    return;
  }
  for (const r of db.recurring) {
    const row = document.createElement('div');
    row.className = 'rec';
    row.innerHTML = `<div class="txt"><b></b><small></small></div>
      <button type="button" class="ghost">Betrag</button><button type="button" class="ghost danger">Beenden</button>`;
    row.querySelector('b').textContent = r.note ? `${r.cat} · ${r.note}` : r.cat;
    row.querySelector('small').textContent =
      `${r.type === 'in' ? '+' : '−'} ${fmt(r.amount)} · jeden Monat am ${r.day}.`;
    const [bAmt, bEnd] = row.querySelectorAll('button');
    bAmt.onclick = () => {
      const v = prompt('Neuer Betrag ab dem nächsten Monat (€):', centsToInput(r.amount));
      if (v === null) return;
      const c = parseAmount(v);
      if (!(c > 0)) { toast('Ungültiger Betrag'); return; }
      r.amount = c; save(); renderRecurring(); toast('Betrag geändert');
    };
    bEnd.onclick = () => {
      if (!confirm('Diese wiederkehrende Buchung beenden? Bereits eingetragene Buchungen bleiben erhalten.')) return;
      db.recurring = db.recurring.filter((x) => x !== r);
      save(); renderRecurring(); render();
    };
    box.appendChild(row);
  }
}
sdlg.addEventListener('click', (e) => { if (e.target === sdlg) sdlg.close(); });
$('#sSave').onclick = () => {
  const b = parseAmount($('#sBudget').value);
  db.budget = b > 0 ? b : 0;
  const co = splitCats($('#sCatsOut').value), ci = splitCats($('#sCatsIn').value);
  if (co.length) db.catsOut = co;
  if (ci.length) db.catsIn = ci;
  save(); sdlg.close(); render();
};

async function shareOrDownload(filename, text, mime) {
  const file = new File([text], filename, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('#exportJson').onclick = () =>
  shareOrDownload(`haushaltsbuch-backup-${isoDate(new Date())}.json`, JSON.stringify(db, null, 1), 'application/json');

$('#exportCsv').onclick = () => {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const rows = [['Datum', 'Art', 'Kategorie', 'Notiz', 'Betrag'].join(';')];
  for (const e of [...db.entries].sort((a, b) => a.date.localeCompare(b.date)))
    rows.push([e.date, e.type === 'in' ? 'Einnahme' : 'Ausgabe', q(e.cat), q(e.note || ''),
      (e.type === 'in' ? '' : '-') + centsToInput(e.amount)].join(';'));
  shareOrDownload(`haushaltsbuch-${isoDate(new Date())}.csv`, '﻿' + rows.join('\n'), 'text/csv');
};

$('#importJson').onclick = () => $('#fileIn').click();
$('#fileIn').onchange = async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.entries)) throw new Error();
    if (!confirm(`Backup mit ${d.entries.length} Buchungen laden? Die aktuellen Daten werden ersetzt.`)) return;
    db = { ...structuredClone(DEFAULTS), ...d }; migrate(); save(); applyRecurring(); sdlg.close(); render(); toast('Backup geladen');
  } catch (_) { toast('Datei ist kein gültiges Backup'); }
};

/* ---------- Start ---------- */
applyRecurring();
render();
// Falls die App über Nacht offen bleibt: beim Zurückkehren neu prüfen
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && applyRecurring()) render();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
