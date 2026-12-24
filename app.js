'use strict';
(() => {
const app = document.getElementById('app');
const secret = decodeURIComponent(location.hash.slice(1));
let cfg = {}, data = null, auth = null, me = null, plan = {}, dirty = false, tab = 'tell', proposals = [], question = '', propNote = '', waiting = false, admin = null, existing = false, runId = 0;

// ---------- small helpers ----------
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } }
};
function h(tag, props, ...kids) {
  const [t, ...cls] = tag.split('.'), e = document.createElement(t);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'disabled' || k === 'open') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(3)) if (kid != null && kid !== false && kid !== '') e.append(kid);
  return e;
}
const btn = (text, fn, alt) => h('button.btn' + (alt ? '.alt' : ''), { type: 'button', onclick: fn }, text);
const link = (text, fn) => h('button.link', { type: 'button', onclick: fn }, text);
const safeUrl = u => /^https:\/\//i.test(u || '') ? u : '';
const out = (u, text) => safeUrl(u) ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, text) : null;
const orn = () => h('div.orn', { 'aria-hidden': 'true' });
// replaceChildren() would print null and false as text; every variable list goes through here.
const put = (box, ...kids) => { box.replaceChildren(...kids.flat(3).filter(k => k != null && k !== false && k !== '')); return box; };
function screen(...kids) { stopVoice(); app.className = ''; put(app, h('div.stack', null, ...kids)); scrollTo(0, 0); }
// Screens after choosing a name share the bar: Inicio, Panorama, Tu plan.
function page(at, ...kids) {
  const go = [['Inicio', home], ['Panorama', outing], ['Tu plan', summary]];
  screen(...kids);
  app.prepend(h('nav', { 'aria-label': 'Secciones' }, go.map(([t, fn]) => h('button', { type: 'button', 'aria-current': t === at ? 'page' : null, onclick: fn }, t))));
}
const front = (...kids) => { screen(...kids); app.className = 'front'; };
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const normal = s => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const newId = () => hex(crypto.getRandomValues(new Uint8Array(12)));

// ---------- crypto ----------
async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(text));
}
async function qrProof() { return hex(await hmac(enc.encode(secret), 'qr')); }
async function unlock(pw, box) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normal(pw) + '\n' + secret), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(box.salt), iterations: box.iter }, base, 256);
  const key = await crypto.subtle.importKey('raw', await hmac(master, 'content'), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(box.iv) }, key, b64(box.ct));
  return { data: JSON.parse(new TextDecoder().decode(plain)), auth: { k: await qrProof(), v: hex(await hmac(master, 'api')) } };
}

// ---------- backend ----------
async function api(body, ms = 25000) {
  if (!cfg.api) throw new Error('offline');
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(cfg.api, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: c.signal, redirect: 'follow' });
    const j = await r.json();
    if (!j.ok) { const e = new Error(j.code || 'error'); e.code = j.code; throw e; }
    return j;
  } finally { clearTimeout(t); }
}

// ---------- entry ----------
function title() {
  const w = cfg.title.split(' '), last = w.pop();
  return h('h1', null, w.join(' ') + ' ', h('em', null, last));
}
function entry(msg) {
  if (!secret) return front(title(), orn(), h('p.center', null, 'Para entrar, abre el link completo que te llegó por mensaje. Ahí viene la llave de esta página.'));
  const inp = h('input', { type: 'password', id: 'pw', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const go = h('button.btn', { type: 'submit' }, 'Entrar'), note = h('p.note', { role: 'alert', hidden: !msg }, msg || '');
  const eye = link('Mostrar', () => { const s = inp.type === 'password'; inp.type = s ? 'text' : 'password'; eye.textContent = s ? 'Ocultar' : 'Mostrar'; });
  front(title(), orn(), h('p.lede', null, cfg.intro),
    h('form.stack', { onsubmit: async ev => {
      ev.preventDefault(); if (!inp.value.trim()) { inp.focus(); return; }
      go.disabled = true; go.textContent = 'Abriendo…'; note.hidden = true;
      try {
        const r = await fetch('content.json?v=' + encodeURIComponent(cfg.v || ''));
        if (!r.ok) throw new Error('net');
        const box = await r.json();
        try { ({ data, auth } = await unlock(inp.value, box)); } catch { throw new Error('pw'); }
        who();
      } catch (e) {
        note.textContent = e.message === 'pw' ? 'Esa clave no abre. Revísala y prueba otra vez; las mayúsculas y las tildes dan lo mismo.' : 'No pude cargar la página. Revisa tu conexión y prueba otra vez.';
        note.hidden = false; go.disabled = false; go.textContent = 'Entrar';
      }
    } }, h('div', null, h('div.row.between', null, h('label', { for: 'pw' }, 'La clave'), eye), inp), note, go),
    h('p.center.small', null, link('Panel', adminLogin)));
}
function who() {
  screen(h('div.head', null, h('h1', null, '¿Quién eres?'), orn()), h('div.names', null, data.siblings.map(s => h('button.name', { type: 'button', onclick: () => pick(s) }, s.name))), h('p.center.small', null, link('Panel', adminLogin)));
}
function pick(s) {
  me = s; dirty = false; existing = false; proposals = []; question = ''; propNote = ''; waiting = false; runId++; tab = 'tell';
  const local = store.get('pano:' + s.name);
  plan = (local && local.plan) || {}; existing = !!local;
  home();
  if (!(local && local.pending)) api({ a: 'load', ...auth, sibling: s.name }).then(r => {
    if (me !== s || dirty || !r.plan) return;
    plan = r.plan; existing = true; store.set('pano:' + s.name, { plan, pending: false });
    const slot = document.getElementById('again'); if (slot) slot.hidden = false;
  }).catch(() => {});
}
function touch() { dirty = true; store.set('pano:' + me.name, { plan, pending: true, draft: true }); }

// ---------- message and drawing ----------
let blobUrl = null;
function home() {
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = URL.createObjectURL(new Blob([me.drawing], { type: 'image/svg+xml' }));
  page('Inicio', h('img.drawing', { src: blobUrl, alt: me.alt, width: 568, height: 392 }), h('h1.greet', null, me.greeting),
    h('div.words', null, me.letter.split(/\n\s*\n/).map(t => h('p', null, t))), h('p.sign', null, data.texts.signature), orn(),
    btn(data.texts.to_outing, outing), h('p.center', { id: 'again', hidden: !existing }, link('Ver lo que ya elegiste', summary)));
}

// ---------- outing ----------
const QUIZ = [
  ['food', '¿Qué te tinca comer?', [['Italiano', 'italiana'], ['Japonés', 'japonesa'], ['Peruano', 'peruana'], ['Carnes', 'carnes'], ['Pescados y mariscos', 'mariscos'], ['Francés', 'francesa'], ['Chileno', 'chilena'], ['Sorpréndeme', 'sorpresa']]],
  ['mood', '¿Con qué ánimo?', [['Tranquilo, para conversar', 'tranquilo'], ['Animado', 'animado'], ['Elegante', 'elegante'], ['Relajado', 'relajado'], ['Con vista', 'vista'], ['En terraza', 'terraza']]],
  ['activity', '¿Y algo más que comer?', [['Cine', 'cine'], ['Museo', 'museo'], ['Teatro', 'teatro'], ['Música en vivo', 'musica'], ['Aire libre', 'airelibre'], ['Un taller', 'taller'], ['Solo comer, feliz', '']]],
  ['area', '¿Por dónde?', [['La Dehesa, Vitacura o cerca', 'oriente'], ['Providencia o más al centro', 'centro'], ['Donde sea', '']]]
];
const WORDS = [[/ital|pasta|pizza/, 'italiana'], [/japon|sushi|nigiri/, 'japonesa'], [/peru|ceviche/, 'peruana'], [/carne|asado|parrilla|lomo/, 'carnes'], [/pescad|marisc|ostra/, 'mariscos'], [/franc|bistro/, 'francesa'], [/chilen/, 'chilena'], [/fusion|nikkei/, 'japonesa'], [/fusion|nikkei/, 'peruana'], [/tranquil|convers|calma/, 'tranquilo'], [/entretenid|animad|carrete|bail/, 'animado'], [/elegant|fino/, 'elegante'], [/vista|altura/, 'vista'], [/terraza|afuera/, 'terraza'], [/cine|pelicula/, 'cine'], [/museo|arte|exposicion/, 'museo'], [/teatro|obra|opera|ballet/, 'teatro'], [/music|concierto|jazz|tocata/, 'musica'], [/aire libre|camin|cerro|parque|pasea/, 'airelibre'], [/taller|ceramic|pintar|manual/, 'taller'], [/dehesa|barnechea|vitacura|condes/, 'oriente'], [/providencia|centro|lastarria|italia\b/, 'centro']];
const ACT = ['cine', 'museo', 'teatro', 'musica', 'airelibre', 'taller'];
const scan = t => { const n = normal(t || ''); return WORDS.filter(w => w[0].test(n)).map(w => w[1]); };
function localIdeas(extra) {
  const q = plan.quiz_answers || {}, want = scan((extra || '') + ' ' + (plan.wishes_text || '')), no = scan(plan.dislikes);
  // What was said last wins: a marked option gives way to newer words on the same subject.
  const said = extra || plan.last === 'text' ? want.slice() : [];
  for (const [k, , opts] of QUIZ) { if (said.some(t => opts.some(x => x[1] === t))) continue; const o = opts.find(x => x[0] === q[k]); if (o && o[1]) want.push(o[1], o[1]); }
  const score = p => p.tags.reduce((n, t) => n + want.filter(w => w === t).length - (no.includes(t) ? 9 : 0), 0) + Math.random() * .5;
  const rank = l => l.map(p => [score(p), p]).filter(x => x[0] > -4).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  const rs = rank(data.places.restaurants).slice(0, 3), as = rank(data.places.activities);
  const withAct = want.some(w => ACT.includes(w)), hit = as.filter(a => a.tags.some(t => ACT.includes(t) && want.includes(t))), pool = hit.length ? hit : as;
  const stop = p => ({ name: p.name, area: p.area, what: p.description, link: p.url || '' });
  return rs.map((r, i) => {
    const a = withAct || (i === 1 && q.activity !== 'Solo comer, feliz') ? pool[i % pool.length] : null;
    return { title: a ? r.name + ' y ' + a.name : r.name, why: '', stops: a ? [stop(a), stop(r)] : [stop(r)] };
  });
}
async function propose(feedback) {
  const run = ++runId, prev = proposals, who0 = me; waiting = true; question = ''; propNote = ''; drawProps();
  document.getElementById('props').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const r = await api({ a: 'recommend', ...auth, sibling: me.name, plan, feedback: feedback || '', last: feedback ? 'feedback' : plan.last || '', previous: prev }, 80000);
    if (run !== runId || me !== who0) return;
    proposals = r.proposals; question = r.question || '';
  } catch (e) {
    if (run !== runId || me !== who0) return;
    proposals = localIdeas(feedback);
    propNote = e.code === 'limit' ? 'Por hoy ya no puedo buscar más, así que aquí van ideas de mi lista.' : 'No pude buscar ideas nuevas en este momento, así que aquí van algunas de mi lista.';
  }
  waiting = false; drawProps();
}
function drawProps() {
  const box = document.getElementById('props'); if (!box) return;
  if (waiting) return put(box, h('div.card.center.tight', null, h('div.wait', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('p', null, 'Buscando lugares de verdad para ti…'), h('p.soft.small', null, 'Puede tardar cerca de un minuto. Si quieres, sigue mirando.')));
  const chosen = plan.chosen_proposal;
  const list = chosen && !proposals.some(p => p.title === chosen.title) ? [chosen, ...proposals] : proposals;
  if (!list.length) return put(box);
  const ask = h('p.note', { role: 'status', hidden: true }, 'Cuéntame qué cambiarías y busco de nuevo.');
  const fb = h('input', { oninput: () => { ask.hidden = true; }, type: 'text', id: 'fb', maxlength: 400, placeholder: 'Algo más tranquilo, más cerca…' });
  put(box, h('div.head', null, h('h2', null, 'Ideas para ti'), orn()), propNote ? h('p.note', null, propNote) : null, ...list.map(p => {
    const on = !!chosen && chosen.title === p.title;
    return h('div.card.tight' + (on ? '.on' : ''), null, h('h3', null, p.title), p.why ? h('p', null, p.why) : null,
      p.stops.map(s => h('div.stop', null, h('b', null, s.name), s.area ? h('span.soft', null, ' · ' + s.area) : null, s.what ? h('div', null, s.what) : null, out(s.link, 'Ver página'))),
      btn(on ? 'Elegido. Tocar para quitar' : 'Elegir este', () => { if (on) delete plan.chosen_proposal; else { plan.chosen_proposal = p; delete plan.restaurant; delete plan.activity; } touch(); drawProps(); drawLists(); }, !on));
  }), question ? h('p.lede', null, question) : null,
    h('form', { onsubmit: ev => { ev.preventDefault(); if (fb.value.trim()) propose(fb.value.trim()); else { ask.hidden = false; fb.focus(); } } },
      h('label', { for: 'fb' }, '¿Cambiamos algo?'), fb, h('div.stack.after', null, ask, h('button.btn.alt', { type: 'submit' }, 'Buscar de nuevo'))));
}
function pickCard(kind, p) {
  const on = plan[kind] === p.name;
  return h('div.item', null, h('button.place', { type: 'button', 'aria-pressed': String(on), onclick: () => {
    if (on) delete plan[kind]; else { plan[kind] = p.name; if (kind === 'restaurant') delete plan.chosen_proposal; }
    touch(); drawLists(); drawProps();
  } }, h('b', null, p.name), h('span.soft.small', null, p.area + ' · ' + p.type), h('span', null, p.description), p.closed_days ? h('span.soft.small', null, 'Cierra: ' + p.closed_days) : null, on ? h('span.small', null, h('strong', null, 'Elegido')) : null), out(p.url, 'Ver página'));
}
let openR = false, openA = false;
function drawLists() {
  const box = document.getElementById('lists'); if (!box) return;
  box.replaceChildren(
    h('details', { open: openR, ontoggle: e => { openR = e.target.open; } }, h('summary', null, 'Lugares para comer'), h('div.stack', null, data.places.restaurants.map(p => pickCard('restaurant', p)))),
    h('details', { open: openA, ontoggle: e => { openA = e.target.open; } }, h('summary', null, 'Actividades'), h('div.stack', null, data.places.activities.map(p => pickCard('activity', p)))));
}
function area(id, label, hint, key, max, ph) {
  const t = h('textarea', { id, maxlength: max, placeholder: ph || '', oninput: () => { if (key !== 'note') plan.last = 'text'; set(key, t.value); } }, plan[key] || '');
  return { t, el: h('div', null, h('label', { for: id }, label, hint ? h('span.soft', null, ' ' + hint) : null), t) };
}
function set(key, v) { if (v && String(v).trim()) plan[key] = v; else delete plan[key]; touch(); }
let recog = null;
function voice(t) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const tip = h('p.soft.small', null, SR ? 'Al hablar, tu navegador transcribe el audio. Aquí no se guarda.' : 'Si prefieres hablar, usa el micrófono de tu teclado.');
  if (!SR) return tip;
  const b = btn('Hablar', () => {
    if (recog) { recog.stop(); return; }
    const r = new SR(), base = t.value ? t.value.trim() + ' ' : '';
    r.lang = 'es-CL'; r.continuous = true; r.interimResults = true; recog = r;
    b.classList.add('rec'); b.textContent = 'Te escucho. Toca para terminar';
    r.onresult = e => { if (!t.isConnected) return; t.value = (base + [...e.results].map(x => x[0].transcript.trim()).join(' ')).slice(0, 1500); plan.last = 'text'; set('wishes_text', t.value); };
    r.onerror = e => { if (e.error !== 'no-speech' && e.error !== 'aborted') { tip.textContent = 'No pude usar el micrófono aquí. Puedes escribir o usar el micrófono de tu teclado.'; b.remove(); } };
    r.onend = () => { recog = null; b.classList.remove('rec'); b.textContent = 'Hablar'; };
    try { r.start(); } catch { r.onend(); }
  }, true);
  return h('div.tight', null, b, tip);
}
const stopVoice = () => { if (recog) { recog.onresult = null; recog.stop(); } };
function outing() {
  const body = h('div.stack');
  const tabs = h('div.tabs', { role: 'tablist' }, ['tell', 'choose'].map(k => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), onclick: () => { if (tab === k) return; tab = k; stopVoice(); fill(); for (const [i, b] of [...tabs.children].entries()) b.setAttribute('aria-selected', String((i ? 'choose' : 'tell') === tab)); } }, k === 'tell' ? 'Escribir o hablar' : 'Marcar opciones')));
  function fill() {
    if (tab === 'tell') {
      const w = area('w', '¿Qué te gustaría hacer?', '', 'wishes_text', 1500, 'Qué te gusta comer, algo que siempre has querido hacer, un lugar pendiente…');
      const d = area('d', '¿Algo que no?', '(si quieres)', 'dislikes', 500);
      body.replaceChildren(w.el, voice(w.t), d.el, btn('Buscar ideas', () => { stopVoice(); propose(); }));
    } else {
      body.replaceChildren(h('p.soft', null, 'Responde lo que quieras o anda directo a la lista.'),
        ...QUIZ.map(([k, q, opts]) => {
          const chips = h('div.chips', { role: 'group', 'aria-label': q });
          const paint = () => chips.replaceChildren(...opts.map(([l]) => h('button.chip', { type: 'button', 'aria-pressed': String((plan.quiz_answers || {})[k] === l), onclick: () => {
            const qa = { ...(plan.quiz_answers || {}) }; if (qa[k] === l) delete qa[k]; else qa[k] = l;
            if (Object.keys(qa).length) plan.quiz_answers = qa; else delete plan.quiz_answers;
            plan.last = 'quiz'; touch(); paint();
          } }, l)));
          paint(); return h('div', null, h('h3', null, q), chips);
        }), btn('Buscar ideas', () => propose()), h('div', { id: 'lists' }));
      drawLists();
    }
  }
  page('Panorama', h('div.head', null, h('h1', null, data.texts.outing_title), orn()), h('p.lede', null, 'Tú eliges el día y la hora. Yo me acomodo.'), h('p', null, 'Nada es obligatorio. Lo que quede en blanco lo conversamos.'), tabs, body, h('div.stack', { id: 'props' }), btn('Seguir', when));
  fill(); drawProps();
}

// ---------- date and transport ----------
// Plans saved before the wording changed keep the old words.
const OLD = { 'Me pasas a buscar': 'Te paso a buscar', 'Llego por mi cuenta': 'Llegas por tu cuenta' };
const now = v => OLD[v] || v;
const pad = n => String(n).padStart(2, '0');
function niceDate(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d:\d\d))?$/.exec(s || ''); if (!m) return s || '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (m[4] ? ', a las ' + m[4] : '');
}
function when() {
  const ex = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)$/.exec(plan.exact_datetime || '');
  let day = ex ? ex[1] : '', hour = ex ? ex[2] : '', mode = ex ? 'exact' : plan.date_hint ? 'hint' : plan.date_later ? 'later' : '';
  const box = h('div.stack'), chips = h('div.chips');
  const sync = () => {
    delete plan.exact_datetime; delete plan.date_hint; delete plan.date_later;
    if (mode === 'exact' && day) { if (hour) plan.exact_datetime = day + 'T' + hour; else plan.date_hint = 'El ' + niceDate(day) + ', hora por ver'; }
    if (mode === 'hint' && hint.trim()) plan.date_hint = hint.trim();
    if (mode === 'later') plan.date_later = true;
    touch();
  };
  let hint = mode === 'hint' ? plan.date_hint : '';
  function paint() {
    chips.replaceChildren(...[['exact', 'Una fecha exacta'], ['hint', 'Más o menos'], ['later', 'Lo vemos después']].map(([k, l]) => h('button.chip', { type: 'button', 'aria-pressed': String(mode === k), onclick: () => { mode = mode === k ? '' : k; sync(); paint(); } }, l)));
    const t = new Date(Date.now() + 864e5), min = t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
    box.replaceChildren();
    if (mode === 'exact') box.append(h('div.row', null,
      h('div.half', null, h('label', { for: 'day' }, 'Día'), h('input', { type: 'date', id: 'day', min, value: day, onchange: e => { day = e.target.value; sync(); } })),
      h('div.half', null, h('label', { for: 'hour' }, 'Hora'), h('input', { type: 'time', id: 'hour', value: hour, onchange: e => { hour = e.target.value; sync(); } }))));
    if (mode === 'hint') box.append(h('div', null, h('label', { for: 'hint' }, 'Cuéntame más o menos cuándo'), h('input', { type: 'text', id: 'hint', maxlength: 200, value: hint, placeholder: 'Un viernes de marzo', oninput: e => { hint = e.target.value; sync(); } })));
  }
  paint();
  const tr = h('div.chips');
  const paintT = () => tr.replaceChildren(...['Te paso a buscar', 'Uber', 'Llegas por tu cuenta', 'Lo vemos después'].map(l => h('button.chip', { type: 'button', 'aria-pressed': String(now(plan.transport) === l), onclick: () => { set('transport', now(plan.transport) === l ? '' : l); paintT(); } }, l)));
  paintT();
  page('Panorama', h('div.head', null, h('h1', null, '¿Cuándo?'), orn()), h('p.lede', null, 'El día y la hora que quieras. Yo me acomodo.'), chips, box, h('h2', null, '¿Cómo llegas?'), tr, btn('Seguir', summary));
}

// ---------- summary ----------
const place = p => p.chosen_proposal ? p.chosen_proposal.title : p.restaurant || '';
function facts(p) {
  const q = p.quiz_answers || {}, d = [], o = [];
  const c = p.chosen_proposal;
  if (c) d.push(['El panorama', c.title + '\n' + c.stops.map(s => s.name + (s.area ? ' (' + s.area + ')' : '')).join('\n')]);
  if (p.restaurant) d.push(['Dónde comemos', p.restaurant]);
  if (!place(p)) { if (q.food) d.push(['Qué comer', q.food]); o.push('El lugar'); }
  if (p.activity) d.push(['Qué hacemos', p.activity]); else if (q.activity && !c) d.push(['Qué hacer', q.activity]);
  if (q.mood && !c) d.push(['El ánimo', q.mood]);
  if (q.area && !place(p)) d.push(['Por dónde', q.area]);
  if (p.exact_datetime) d.push(['Cuándo', niceDate(p.exact_datetime)]); else if (p.date_hint) { d.push(['Cuándo, más o menos', p.date_hint]); o.push('El día exacto'); } else o.push('El día y la hora');
  if (p.transport && p.transport !== 'Lo vemos después') d.push(['Cómo llegas', now(p.transport)]); else o.push('Cómo llegar');
  if (p.wishes_text) d.push(['Lo que me contaste', p.wishes_text]);
  if (p.dislikes) d.push(['Mejor evitar', p.dislikes]);
  return { d, o };
}
const dl = rows => h('dl', null, rows.map(([a, b]) => [h('dt', null, a), h('dd', null, b)]));
function summary() {
  const { d, o } = facts(plan), n = area('n', '¿Algo más?', '(si quieres)', 'note', 1500);
  const msg = h('div'), save = btn('Guardar', () => doSave(save, msg));
  page('Tu plan', h('div.head', null, h('h1', null, 'Así va quedando'), orn()),
    d.length ? h('div.card', null, h('h3', null, 'Lo decidido'), dl(d)) : h('p', null, 'Todavía no hay nada decidido, y está perfecto. Guarda igual y lo conversamos.'),
    o.length ? h('div', null, h('h3', null, 'Por conversar'), h('ul', null, o.map(x => h('li', null, x))), h('p.soft', null, 'Esto lo vemos después, sin apuro.')) : null,
    n.el, msg, save, h('div', null, h('div', null, link('Cambiar el panorama', outing)), h('div', null, link('Cambiar la fecha o cómo llegar', when))));
}
function plainPlan() { const { d, o } = facts(plan); return [me.name, ...d.map(x => x[0] + ': ' + x[1]), plan.note ? 'Nota: ' + plan.note : '', o.length ? 'Por conversar: ' + o.join(', ') : ''].filter(Boolean).join('\n'); }
let saving = null;
async function doSave(b, msg) {
  const s = me, body = JSON.stringify(plan);
  if (!saving || saving.body !== body || saving.name !== s.name) saving = { id: newId(), body, name: s.name };
  b.disabled = true; b.textContent = 'Guardando…'; msg.replaceChildren();
  try {
    await api({ a: 'save', ...auth, sibling: s.name, id: saving.id, plan });
    saving = null; dirty = false; existing = true; store.set('pano:' + s.name, { plan, pending: false }); done();
  } catch {
    store.set('pano:' + s.name, { plan, pending: true });
    const copy = btn('Copiar tu respuesta', async () => { try { await navigator.clipboard.writeText(plainPlan()); copy.textContent = 'Copiada'; } catch { msg.append(h('p.note', null, plainPlan())); } }, true);
    msg.replaceChildren(h('div.note.stack', { role: 'alert' }, h('p', null, 'No alcanzó a llegar. Quedó guardado solo en este teléfono. Prueba otra vez en un rato, o copia tu respuesta y mándamela.'), copy));
    b.disabled = false; b.textContent = 'Probar otra vez';
  }
}
function done() {
  page('Tu plan', h('div.head.done', null, h('h1', null, 'Listo, quedó guardado.'), orn(), h('p.lede', null, data.texts.done)), h('p.center', null, 'Si cambias de idea, entra de nuevo con el mismo link y lo ajustas.'), btn('Ver tu plan', summary, true));
}

// ---------- owner panel ----------
function adminLogin() {
  const inp = h('input', { type: 'password', id: 'apw', autocomplete: 'off' }), go = h('button.btn', { type: 'submit' }, 'Entrar'), note = h('p.note', { role: 'alert', hidden: true });
  screen(h('div.head', null, h('h1', null, 'Panel'), orn()), h('form.stack', { onsubmit: async ev => {
    ev.preventDefault(); go.disabled = true; note.hidden = true;
    try { admin = { k: await qrProof(), pw: inp.value }; await panel(); }
    catch (e) { admin = null; note.textContent = e.code === 'auth' ? 'Esa clave no es.' : e.code === 'wait' ? 'Muchos intentos. Espera 15 minutos.' : 'No pude conectar con el servidor.'; note.hidden = false; go.disabled = false; }
  } }, h('div', null, h('label', { for: 'apw' }, 'Tu clave del panel'), inp), note, go), link('Volver', () => data ? who() : entry()));
}
const stamp = s => new Date(s).toLocaleString('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const LABEL = { wishes_text: 'lo que quiere', dislikes: 'lo que no', restaurant: 'lugar', activity: 'actividad', quiz_answers: 'preguntas', chosen_proposal: 'panorama elegido', exact_datetime: 'fecha', date_hint: 'fecha aproximada', transport: 'cómo llega', note: 'nota' };
const show = v => v == null ? 'nada' : typeof v === 'string' ? (/^\d{4}-\d\d-\d\dT/.test(v) ? niceDate(v) : now(v)) : v.title || Object.values(v).join(', ');
async function panel() {
  const r = await api({ a: 'admin_list', ...admin });
  screen(h('div.head', null, h('h1', null, 'Panel'), orn()), link('Actualizar', () => panel().catch(() => {})), ...r.siblings.map(s => {
    const vs = s.versions, last = vs[vs.length - 1];
    if (!last) return h('div.card', null, h('h3', null, s.name), h('p.soft', null, 'Todavía no responde.'));
    const p = last.plan, { d, o } = facts(p);
    if (p.note) d.push(['Nota', p.note]);
    const hist = vs.map((v, i) => { const a = i ? vs[i - 1].plan : {}, b = v.plan; return { at: v.at, ch: Object.keys(LABEL).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => LABEL[k] + ': ' + (i && a[k] != null ? show(a[k]) + ' → ' : '') + show(b[k])) }; }).reverse();
    return h('div.card.stack', null, h('div', null, h('h3', null, s.name), h('p.soft.small', null, 'Último cambio: ' + stamp(last.at))),
      d.length ? dl(d) : h('p', null, 'Guardó sin decidir nada.'), o.length ? h('p', null, h('strong', null, 'Falta: '), o.join(', ').toLowerCase()) : h('p', null, h('strong', null, 'Está todo decidido.')),
      h('details', null, h('summary', null, 'Historial'), h('div.stack', null, hist.map(x => h('div.small', null, h('strong', null, stamp(x.at)), h('ul', null, x.ch.length ? x.ch.map(c => h('li', null, c)) : h('li', null, 'sin cambios')))))),
      calendar(s, p));
  }), link('Salir', () => { admin = null; data ? who() : entry(); }));
}
function calendar(s, p) {
  const box = h('div.stack'), ev = s.event, val = p.exact_datetime || (ev && ev.start) || '';
  const start = info => {
    const day = h('input', { type: 'date', value: val.slice(0, 10), 'aria-label': 'Día' }), hour = h('input', { type: 'time', value: val.slice(11, 16), 'aria-label': 'Hora' });
    const say = h('div');
    const run = async confirm => {
      if (!day.value || !hour.value) { say.replaceChildren(h('p.note', null, 'Pon el día y la hora para crear el evento.')); return; }
      const datetime = day.value + 'T' + hour.value; say.replaceChildren(h('p.soft', null, 'Un segundo…'));
      try {
        const r = await api({ a: 'admin_calendar', ...admin, sibling: s.name, datetime, confirm }, 40000);
        if (r.preview) say.replaceChildren(h('div.note.stack', null, h('p', null, niceDate(datetime) + ', ' + r.hours + ' horas.'), r.clashes.length ? h('p', null, 'Ojo, topa con: ' + r.clashes.join(', ')) : h('p', null, 'No topa con nada de tu calendario.'), btn(r.exists ? 'Sí, actualizar el evento' : 'Sí, crear el evento', () => run(true))));
        else { s.event = { start: r.start }; box.replaceChildren(h('p.note', null, (r.updated ? 'Evento actualizado: ' : 'Evento creado: ') + niceDate(r.start))); }
      } catch (e) { say.replaceChildren(h('p.note', { role: 'alert' }, e.code === 'past' ? 'Esa fecha ya pasó.' : 'No pude hacerlo. No se creó nada que yo sepa; revisa tu calendario y prueba otra vez.')); }
    };
    put(box, info, h('div.row', null, h('div.half', null, day), h('div.half', null, hour)), btn(ev ? 'Actualizar en mi calendario' : 'Crear en mi calendario', () => run(false), true), say);
  };
  start(ev ? h('p.small', null, 'En tu calendario: ' + niceDate(ev.start) + (p.exact_datetime && p.exact_datetime !== ev.start ? '. Ojo: después cambió la fecha.' : '')) : null);
  return box;
}

// ---------- start ----------
(async () => {
  try { cfg = await (await fetch('config.json', { cache: 'no-store' })).json(); } catch { cfg = { title: 'Una tarde contigo', intro: '' }; }
  document.title = cfg.title;
  if (!window.isSecureContext || !crypto.subtle) return screen(h('p.note', null, 'Este navegador no puede abrir la página. Prueba con Chrome o Safari.'));
  entry();
})();
addEventListener('hashchange', () => location.reload());
})();
