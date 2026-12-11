'use strict';

/* ---------- Daten ---------- */
const KEY = 'haushaltsbuch.v1';
const DEFAULTS = {
  entries: [],          // {id, type:'in'|'out', amount (Cent), cat, note, date:'YYYY-MM-DD'}
  budget: 0,            // Cent, 0 = aus
  catsOut: ['Lebensmittel', 'Wohnen', 'Mobilität', 'Freizeit', 'Kleidung', 'Gesundheit', 'Verträge', 'Sonstiges'],
  catsIn: ['Gehalt', 'Kindergeld', 'Sonstiges'],
};

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.entries)) return { ...DEFAULTS, ...d };
  } catch (_) {}
  return structuredClone(DEFAULTS);
}
let db = load();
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

  // Kategorien
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  $('#catCard').hidden = cats.length === 0;
  const max = cats.length ? cats[0][1] : 1;
  $('#cats').innerHTML = '';
  for (const [name, val] of cats) {
    const li = document.createElement('li');
    const pct = sumOut ? Math.round((val / sumOut) * 100) : 0;
    li.innerHTML = `<div class="row"><span></span><span class="num"></span></div><div class="bar"><div></div></div>`;
    li.querySelector('.row span').textContent = name;
    li.querySelector('.row .num').textContent = `${fmt(val)} · ${pct} %`;
    li.querySelector('.bar div').style.width = (val / max) * 100 + '%';
    $('#cats').appendChild(li);
  }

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
      const amt = b.querySelector('.amt');
      amt.textContent = (e.type === 'in' ? '+ ' : '− ') + fmt(e.amount);
      amt.classList.add(e.type);
      b.onclick = () => openEntry(e.type, e);
      wrap.appendChild(b);
    }
    box.appendChild(d);
  }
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
  // Neues Datum: heute, falls aktueller Monat angezeigt wird, sonst der 1. des Monats
  const today = new Date();
  const inShownMonth = today.getFullYear() === cur.y && today.getMonth() === cur.m;
  $('#fDate').value = entry ? entry.date : isoDate(inShownMonth ? today : new Date(cur.y, cur.m, 1));
  $('#fDelete').hidden = !entry;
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
  else db.entries.push({ id: uid(), ...data });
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
  sdlg.showModal();
};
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
    db = { ...DEFAULTS, ...d }; save(); sdlg.close(); render(); toast('Backup geladen');
  } catch (_) { toast('Datei ist kein gültiges Backup'); }
};

/* ---------- Start ---------- */
render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
