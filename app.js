'use strict';

// BingAPP: interfaz y datos locales; el contenido sincronizado siempre viaja cifrado.
const APP_VERSION = '0.2.0';
const track = (path) => { try { window.va?.('pageview', { path }); } catch (_) {} };
const trackLabel = (label) => track(`/${label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
const STORAGE_KEY = 'bingapp:v1';
const DISPLAY_KEY = 'bingapp:display';
const SESSION_KEY = 'bingapp:session';
const ME_KEY = 'bingapp:meId';
const CHAT_READ_KEY = 'bingapp:chatRead';
const CHAT_QUEUE_KEY = 'bingapp:chatQueue';
const INSTALL_HINT_KEY = 'bingapp:installHint';
const API = 'api/sync';
const ITERATIONS = 200000;
const CATEGORIES = ['cena','fiesta','concierto','viaje','deporte','cultura','escapada','otro'];
const EMOJIS = { cena:'🍽️', fiesta:'🎉', concierto:'🎵', viaje:'✈️', deporte:'⚽', cultura:'🎭', escapada:'🌄', otro:'✨' };
const $ = (id) => document.getElementById(id);
const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function localISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
const today = () => localISO();
const fmtDate = (d, opts = { weekday:'short', day:'numeric', month:'short' }) => d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', opts) : 'Sin fecha';
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch (_) { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
const toast = (s) => { document.querySelector('.toast')?.remove(); const el=document.createElement('div'); el.className='toast'; el.setAttribute('role','status'); el.textContent=s; document.body.append(el); setTimeout(()=>el.remove(),3000); };
const data = read(STORAGE_KEY, { members:[], plans:[] });
let account = read(SESSION_KEY, null), meId = localStorage.getItem(ME_KEY), tab = 'planes', activePlan = null;
let revision = 0;
let syncing = false;
let syncAgain = false;
let pushTimer = 0;
let chatItems = read('bingapp:chat', []);
let unread = 0;
let chatRead = Number(localStorage.getItem(CHAT_READ_KEY) || 0);
let displayPrefs = { theme: 'auto' };
const persist = () => { write(STORAGE_KEY, data); queuePush(); };
const me = () => data.members.find(m => m.id === meId);
const member = (id) => data.members.find(m => m.id === id);
const safeColor = (value) => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#ff765f';
const safeEmoji = (value) => Array.from(String(value || '🙂')).slice(0, 8).join('') || '🙂';
const safeName = (value) => String(value || '').trim().slice(0, 40);
data.members = (Array.isArray(data.members) ? data.members : []).map((person) => ({
  ...person,
  name: safeName(person.name),
  emoji: safeEmoji(person.emoji),
  color: safeColor(person.color),
}));
data.plans = Array.isArray(data.plans) ? data.plans : [];
const safePlace = (p) => p && typeof p === 'object' ? { name:String(p.name||'').slice(0,200), url:/^https:\/\//.test(p.url||'')?String(p.url).slice(0,800):'', lat:Number.isFinite(+p.lat)?+p.lat:null, lng:Number.isFinite(+p.lng)?+p.lng:null } : null;
function iconLogo() {
  document.querySelectorAll('.logo-slot').forEach(el => { const size=Number(el.dataset.logo)||32;
    const svg=window.BingLogo?.svg?.(size); el.innerHTML=svg || `<span class="logo-fallback" aria-hidden="true">B</span>`; });
  $('app-version').textContent = `Versión ${APP_VERSION}`;
}
function showApp() { document.body.classList.remove('logged-out'); $('group-label').textContent=account?.name||''; }
function openSheet(title, body, cls='') {
  document.querySelector('.sheet-backdrop')?.remove(); const back=document.createElement('div'); back.className='sheet-backdrop';
  back.innerHTML=`<section class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="sheet-head"><h2>${esc(title)}</h2><button class="icon-btn" type="button" data-close aria-label="Cerrar">×</button></div><div class="sheet-body">${body}</div></section>`;
  back.addEventListener('click',e=>{ if(e.target===back||e.target.closest('[data-close]')) back.remove(); }); document.body.append(back); back.querySelector('button')?.focus(); return back.querySelector('.sheet');
}
function dateField(name, val = '') {
  const fieldNames = { Fecha: 'date', Hasta: 'endDate' };
  return `<label class="field">${esc(name)}<input name="${fieldNames[name] || name}" type="date" value="${esc(val || '')}" /></label>`;
}

function textField(label, val = '', placeholder = '') {
  const fieldNames = { Título: 'title', Lugar: 'place', Enlace: 'link', Nombre: 'name' };
  return `<label class="field">${esc(label)}<input name="${fieldNames[label] || label}" value="${esc(val)}" placeholder="${esc(placeholder)}" /></label>`;
}
function formPlan(plan = null, proposal = false) {
  const initial = plan || {};
  const id = initial.id || null;
  const currentPlan = () => (id ? data.plans.find((item) => item.id === id) : null);
  proposal = proposal || initial.status === 'propuesta';

  const categories = CATEGORIES.map((category) => {
    const selected = initial.category === category ? 'selected' : '';
    return `<option value="${category}" ${selected}>${EMOJIS[category]} ${category[0].toUpperCase()}${category.slice(1)}</option>`;
  }).join('');
  const title = id ? (proposal ? 'Editar propuesta' : 'Editar plan') : (proposal ? 'Proponer plan' : 'Nuevo plan');
  const dateOptions = proposal
    ? `<fieldset class="field wide"><legend>Opciones de fecha</legend><div class="option-inputs"><input type="date" name="optdate"><input type="time" name="opttime"><button class="ghost-btn" id="add-option" type="button">Añadir opción</button></div><div id="option-list"></div></fieldset>`
    : '';
  const fields = `
    <form id="plan-form" class="form-grid">
      ${textField('Título', initial.title || '', '¿Qué hacemos?')}
      <label class="field">Tipo<select name="category">${categories}</select></label>
      ${dateField('Fecha', initial.date)}
      <label class="field">Hora<input name="time" type="time" value="${esc(initial.time || '')}"></label>
      <div class="date-shortcuts wide"><button type="button" data-date-shortcut="0">Hoy</button><button type="button" data-date-shortcut="1">Mañana</button><button type="button" data-date-shortcut="weekend">Este finde</button></div>
      ${dateField('Hasta', initial.endDate)}
      ${textField('Lugar', initial.place?.name || '', 'Nombre del sitio o pega un enlace de Maps')}
      <button class="ghost-btn wide" id="paste-maps" type="button">📍 Pegar de Google Maps o Apple Maps</button>
      ${textField('Enlace', initial.link || '', 'https://')}
      <label class="field wide">Notas<textarea name="notes" rows="3">${esc(initial.notes || '')}</textarea></label>
      ${dateOptions}
      <div class="form-actions wide"><button class="primary-btn" type="submit">${id ? 'Guardar cambios' : proposal ? 'Publicar propuesta' : 'Crear plan'}</button></div>
    </form>`;
  const sheet = openSheet(title, fields, 'tall');
  const form = sheet.querySelector('#plan-form');
  const options = [...(initial.dateOptions || [])];

  const renderOptions = () => {
    const list = sheet.querySelector('#option-list');
    if (!list) return;
    list.innerHTML = options.map((option) => `
      <span class="option-chip">${fmtDate(option.date)} ${esc(option.time || '')}
        <button type="button" data-remove-option="${esc(option.id)}" aria-label="Quitar">×</button>
      </span>`).join('');
  };

  sheet.querySelectorAll('[data-date-shortcut]').forEach((button) => {
    button.addEventListener('click', () => {
      const date = new Date();
      const shortcut = button.dataset.dateShortcut;
      if (shortcut === 'weekend') {
        const offset = date.getDay() === 0 || date.getDay() === 6 ? 0 : (6 - date.getDay() + 7) % 7;
        date.setDate(date.getDate() + offset);
      } else {
        date.setDate(date.getDate() + Number(shortcut));
      }
      form.elements.date.value = localISO(date);
    });
  });

  sheet.querySelector('#paste-maps').addEventListener('click', async () => {
    try {
      const clipboardText = await navigator.clipboard.readText();
      const location = parseMapsText(clipboardText);
      if (!location) return toast('No hay un enlace de Mapas copiado.');
      form.elements.place.value = location.name || location.url;
      form.elements.link.value = location.url;
      toast('Ubicación pegada');
    } catch (_) {
      toast('Permite pegar desde el portapapeles o pega el enlace en Lugar.');
    }
  });

  renderOptions();
  sheet.querySelector('#add-option')?.addEventListener('click', () => {
    const date = form.elements.optdate.value;
    if (!date) return toast('Elige una fecha.');
    options.push({ id: uid(), date, time: form.elements.opttime.value || null });
    renderOptions();
  });
  sheet.querySelector('#option-list')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-option]');
    if (!button) return;
    const index = options.findIndex((option) => option.id === button.dataset.removeOption);
    if (index >= 0) options.splice(index, 1);
    renderOptions();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const values = new FormData(form);
    const planTitle = String(values.get('title') || '').trim().slice(0, 120);
    if (!planTitle) return toast('Ponle un título al plan.');
    const now = Date.now();
    const placeName = String(values.get('place') || '').trim();
    const mapsLocation = parseMapsText(placeName);
    const updated = {
      title: planTitle,
      category: values.get('category'),
      status: proposal ? 'propuesta' : (currentPlan()?.status || 'plan'),
      date: values.get('date') || null,
      time: values.get('time') || null,
      endDate: values.get('endDate') || null,
      place: mapsLocation || (placeName ? { name: placeName, url: '', lat: null, lng: null } : null),
      link: String(values.get('link') || '').trim(),
      notes: String(values.get('notes') || '').trim(),
      updatedAt: now,
    };

    if (id) {
      const target = currentPlan();
      if (!target) return toast('Este plan ya no está disponible.');
      Object.assign(target, updated);
      if (proposal) target.dateOptions = options;
    } else {
      data.plans.push({
        ...updated,
        id: uid(),
        createdAt: now,
        createdBy: meId,
        rsvp: {},
        votes: {},
        dateOptions: proposal ? options : [],
        attachments: [],
        checklist: [],
        expenses: [],
        deleted: false,
      });
    }
    persist();
    sheet.closest('.sheet-backdrop').remove();
    render();
    toast(proposal ? 'Propuesta guardada' : 'Plan guardado');
  });
}

function parseMapsText(text){const raw=String(text||'').trim(),m=raw.match(/https?:\/\/(?:maps\.apple(?:\.com)?|maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s]*/i);if(!m)return null;const url=m[0].replace(/[),.;]+$/,'').replace(/^http:/,'https:');let name='';let lat=null,lng=null;try{const u=new URL(url),q=u.searchParams,pair=v=>String(v||'').match(/^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/),c=u.pathname.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/)||pair(q.get('ll'))||pair(q.get('coordinate'))||pair(q.get('q'))||pair(q.get('query'));if(c){lat=Number(c[1]);lng=Number(c[2]);}const place=u.pathname.match(/\/maps\/place\/([^/@]+)/),label=q.get('name')||q.get('q')||q.get('query')||'';name=place?decodeURIComponent(place[1].replace(/\+/g,' ')):label;if(name&&pair(name))name='';}catch(_){}if(!name)name=raw.replace(m[0],'').split('\n').map(x=>x.trim()).find(Boolean)||'';return {name,url,lat,lng};}
function showLogin() {
  document.body.classList.add('logged-out');
  $('group-label').textContent = '';
  $('view').innerHTML = `<section class="welcome"><div class="welcome-mark">${window.BingLogo?.svg?.(56) || ''}</div><h1>Planes que salen mejor <em>en grupo</em></h1><p>Una cuadrilla, un sitio para organizarlo todo.</p><form id="login-form" class="login-card"><label class="field">Nombre de la cuadrilla<input name="name" autocomplete="organization" required placeholder="Los del jueves" /></label><label class="field">Contraseña compartida<input name="password" type="password" autocomplete="current-password" required /></label><label id="invite-wrap" class="field" hidden>Clave de registro<input name="invite" type="password" /></label><div class="form-actions"><button class="primary-btn" type="submit">Entrar</button><button class="text-btn" id="register-btn" type="button">Crear cuadrilla</button></div><p class="muted small" id="login-hint">La contraseña es la misma para toda la cuadrilla.</p></form></section>`;
  let registering = false;
  $('register-btn').onclick = () => {
    registering = !registering;
    $('invite-wrap').hidden = !registering;
    $('register-btn').textContent = registering ? 'Ya tengo cuadrilla' : 'Crear cuadrilla';
    $('login-form').querySelector('.primary-btn').textContent = registering ? 'Crear cuadrilla' : 'Entrar';
  };
  $('login-form').onsubmit = async (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const name = safeName(formData.get('name'));
    const password = String(formData.get('password'));
    if (!name || !password) return;
    const submitButton = $('login-form').querySelector('.primary-btn');
    submitButton.disabled = true;
    try {
      const normalizedName = name.trim().toLowerCase();
      const group = await sha256hex(`bingapp:${normalizedName}`);
      const authBits = await derive(password, `bingapp-auth:${normalizedName}`);
      const keyBits = await derive(password, `bingapp-key:${normalizedName}`);
      const next = { name, group, auth: hex(authBits), key: b64(keyBits) };
      if (registering) {
        await api('register', { invite: String(formData.get('invite') || '') }, next);
      }
      // Valida la contraseña con el servidor antes de guardar una sesión local.
      const remote = await api('pull', {}, next);
      if (remote.blob) await decrypt(remote.blob, next);
      account = next;
      write(SESSION_KEY, account);
      await syncNow(true);
      if (!meId && !memberPickerOpen()) chooseMember();
      if (meId) {
        showApp();
        render();
      }
    } catch (error) {
      toast(errorMessage(error));
    } finally {
      const currentButton = $('login-form')?.querySelector('.primary-btn');
      if (currentButton) currentButton.disabled = false;
    }
  };
}
function chooseMember() {
  if (memberPickerOpen()) return;
  const choices = data.members.map((person) => `
    <button class="member-choice" type="button" data-member="${esc(person.id)}">
      <span class="avatar" style="--avatar:${esc(safeColor(person.color))}">${esc(safeEmoji(person.emoji))}</span>
      <b>${esc(safeName(person.name))}</b><small>Entrar como</small>
    </button>`).join('');
  const content = `
    <p class="muted">Elige tu perfil o crea uno nuevo para esta cuadrilla.</p>
    <div class="member-choices">${choices}</div>
    <form id="member-form" class="form-grid compact">
      ${textField('Nombre', '', 'Tu nombre')}
      <label class="field">Emoji<input name="emoji" value="🙂" maxlength="8"></label>
      <label class="field">Color<input name="color" type="color" value="#ff765f"></label>
      <button class="primary-btn wide" type="submit">Crear mi perfil</button>
    </form>`;
  const sheet = openSheet('¿Quién eres?', content, 'tall');
  sheet.querySelectorAll('[data-member]').forEach((button) => {
    button.addEventListener('click', () => setMe(button.dataset.member));
  });
  sheet.querySelector('#member-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const name = safeName(values.get('name'));
    if (!name) return;
    const person = {
      id: uid(),
      name,
      emoji: safeEmoji(values.get('emoji')),
      color: safeColor(values.get('color')),
      updatedAt: Date.now(),
    };
    data.members.push(person);
    persist();
    setMe(person.id);
  });
}

function setMe(id) {
  meId = id;
  localStorage.setItem(ME_KEY, id);
  document.querySelector('.sheet-backdrop')?.remove();
  showApp();
  render();
  updateUnread();
  syncNow(true);
}

function memberPickerOpen() {
  return document.querySelector('.sheet[aria-label="¿Quién eres?"]') !== null;
}

function render() {
  const host=$('view'); if(!account){showLogin();return;} $('group-label').textContent=account.name; document.querySelectorAll('.tab-btn').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  if (tab === 'chat' && $('chat-form')) {
    updateChatLog();
    return;
  }
  if(tab==='planes') renderPlans(host); else if(tab==='propuestas') renderProposals(host); else if(tab==='chat') renderChat(host); else renderGroup(host);
}
function refreshOpenPlan() {
  const sheet = document.querySelector('.sheet[data-plan-id]');
  if (!sheet) return;
  const id = sheet.dataset.planId;
  if (sheet.querySelector('input:focus, textarea:focus, select:focus')) {
    sheet.dataset.refreshPending = 'true';
    return;
  }
  const current = data.plans.find((plan) => plan.id === id);
  if (current) openPlan(current);
}
document.addEventListener('focusout', (event) => {
  const sheet = event.target.closest('.sheet[data-refresh-pending="true"]');
  if (sheet) setTimeout(refreshOpenPlan, 0);
});
function soonPlans(){return data.plans.filter(p=>!p.deleted&&p.status==='plan'&&p.date&&p.date>=today()).sort((a,b)=>a.date.localeCompare(b.date)||String(a.time||'').localeCompare(String(b.time||'')));}
function mapsHref(loc){if(!loc)return '';if(/^https:\/\/[^\s]+$/i.test(loc.url||''))return loc.url;const q=loc.lat!=null&&loc.lng!=null?`${loc.lat},${loc.lng}`:loc.name||'';return /iPhone|iPad|iPod/i.test(navigator.userAgent)?`https://maps.apple.com/?q=${encodeURIComponent(q)}`:`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;}
function planCard(p){const attending=Object.entries(p.rsvp||{}).filter(([,r])=>r.v==='si').map(([id])=>member(id)).filter(Boolean);const msgs=chatItems.filter(m=>m.planId===p.id).length;const map=mapsHref(p.place);return `<article class="plan-card" data-plan="${esc(p.id)}"><button class="card-open" type="button" data-open-plan="${esc(p.id)}"><span class="plan-emoji">${esc(EMOJIS[p.category]||'✨')}</span><span class="plan-copy"><b>${esc(p.title)}</b><small>${fmtDate(p.date)}${p.time?` · ${esc(p.time)}`:''}</small></span><span class="card-chevron">›</span></button>${p.place?.name?`<a class="map-link" href="${esc(map)}" target="_blank" rel="noopener noreferrer">📍 ${esc(p.place.name)}</a>`:''}<div class="plan-meta"><span class="avatar-stack">${attending.slice(0,5).map(m=>`<i class="avatar tiny" style="--avatar:${esc(safeColor(m.color))}">${esc(safeEmoji(m.emoji))}</i>`).join('')}${attending.length?`<small>${attending.length} van</small>`:'<small>Sin respuestas aún</small>'}</span><span>${(p.attachments||[]).filter((attachment)=>!attachment.deleted).length?`📎 ${(p.attachments||[]).filter((attachment)=>!attachment.deleted).length}`:''} ${msgs?`💬 ${msgs}`:''}</span></div></article>`;}
function renderPlans(host){const plans=soonPlans(), undated=data.plans.filter(p=>!p.deleted&&p.status==='plan'&&!p.date), past=data.plans.filter(p=>!p.deleted&&p.status==='plan'&&p.date<today()).sort((a,b)=>b.date.localeCompare(a.date)), next=plans[0], month=plans.filter(p=>p.date.slice(0,7)===today().slice(0,7)).length, proposals=data.plans.filter(p=>p.status==='propuesta'&&!p.deleted&&!p.votes?.[meId]).length, unanswered=plans.filter(p=>!p.rsvp?.[meId]).length;
  let sections={'Esta semana':[],'Este mes':[],'Más adelante':[],'Sin fecha':undated};plans.forEach(p=>{const delta=(new Date(p.date+'T12:00:00')-new Date(today()+'T12:00:00'))/864e5;sections[delta<7?'Esta semana':p.date.slice(0,7)===today().slice(0,7)?'Este mes':'Más adelante'].push(p);});
  const days=next?Math.ceil((new Date(next.date+'T12:00:00')-new Date(today()+'T12:00:00'))/864e5):null;
  host.innerHTML=`<section class="hero-summary"><div><span class="eyebrow">PRÓXIMO PLAN</span><h1>${next?esc(next.title):'¿Qué hacemos?'}</h1><p>${next?`${fmtDate(next.date)}${next.time?' · '+esc(next.time):''} · Faltan ${days===0?'hoy':days===1?'1 día':`${days} días`}`:'Dale al + y pon la primera idea sobre la mesa.'}</p></div><span class="hero-emoji">${next?esc(EMOJIS[next.category]||'✨'):'🗓️'}</span><div class="summary-stats"><span><b>${month}</b><small>este mes</small></span><span><b>${proposals}</b><small>propuestas</small></span><span><b>${unanswered}</b><small>por responder</small></span></div></section>
  ${Object.entries(sections).filter(([,xs])=>xs.length).map(([name,xs])=>`<section class="list-section"><h2>${esc(name)}</h2><div class="plan-list">${xs.map(planCard).join('')}</div></section>`).join('')||`<div class="empty-state"><span>🌤️</span><h2>La agenda está despejada</h2><p>Propón algo y que empiece el plan.</p><button class="primary-btn" data-create="plan">Crear un plan</button></div>`}${past.length?`<details class="past-plans"><summary>Ya vividos · ${past.length}</summary><div class="plan-list">${past.map(planCard).join('')}</div></details>`:''}`;
  wirePlanCards(host);
}
function renderProposals(host){const plans=data.plans.filter(p=>p.status==='propuesta'&&!p.deleted);host.innerHTML=`<div class="page-heading"><span class="eyebrow">IDEAS PARA LOS PRÓXIMOS DÍAS</span><h1>Propuestas</h1><p>Votad fecha y ganas; luego lo cerramos.</p></div>${plans.map(p=>`<article class="proposal-card"><div class="proposal-head"><span>${esc(EMOJIS[p.category]||'✨')}</span><div><h2>${esc(p.title)}</h2><small>${esc(p.notes||'Propuesta de la cuadrilla')}</small></div><button class="icon-btn" data-open-plan="${esc(p.id)}" aria-label="Abrir propuesta">···</button></div><div class="date-options">${(p.dateOptions||[]).map(o=>{const voters=Object.entries(p.votes||{}).filter(([,v])=>v.optionIds?.includes(o.id));const mine=p.votes?.[meId]?.optionIds?.includes(o.id);return `<button class="date-option ${mine?'selected':''}" data-vote="${esc(o.id)}" data-plan="${esc(p.id)}"><span>${fmtDate(o.date)}${o.time?` · ${esc(o.time)}`:''}</span><b>${voters.length} ${voters.length===1?'voto':'votos'}</b><small>${voters.map(([id])=>esc(safeEmoji(member(id)?.emoji))).join(' ')||'Sin votos'}</small></button>`;}).join('')||'<p class="muted">Aún no hay fechas. Edita para añadir opciones.</p>'}</div><div class="proposal-actions"><button class="ghost-btn" data-rsvp="${esc(p.id)}">🙋 Me apunto</button><button class="primary-btn" data-convert="${esc(p.id)}">Convertir en plan</button></div></article>`).join('')||`<div class="empty-state"><span>💡</span><h2>¿Una idea en el aire?</h2><p>Propón fechas y deja que la cuadrilla vote.</p><button class="primary-btn" data-create="proposal">Hacer propuesta</button></div>`}`;
  host.querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>{const p=data.plans.find(x=>x.id===b.dataset.plan), old=p.votes?.[meId]?.optionIds||[], id=b.dataset.vote; p.votes={...p.votes,[meId]:{optionIds:old.includes(id)?old.filter(x=>x!==id):[...old,id],at:Date.now()}};persist();render();});
  host.querySelectorAll('[data-convert]').forEach(b=>b.onclick=()=>{const p=data.plans.find(x=>x.id===b.dataset.convert);const best=(p.dateOptions||[]).slice().sort((a,b)=>voteCount(p,b.id)-voteCount(p,a.id))[0];if(best){p.date=best.date;p.time=best.time;}p.status='plan';p.updatedAt=Date.now();persist();render();toast('Propuesta convertida en plan');});
  host.querySelectorAll('[data-rsvp]').forEach(b=>b.onclick=()=>{const p=data.plans.find(x=>x.id===b.dataset.rsvp);p.rsvp={...p.rsvp,[meId]:{v:p.rsvp?.[meId]?.v==='si'?'quiza':'si',at:Date.now()}};persist();render();});wirePlanCards(host);
}
function voteCount(p,id){return Object.values(p.votes||{}).filter(v=>v.optionIds?.includes(id)).length;}
function wirePlanCards(host){host.querySelectorAll('[data-open-plan]').forEach(b=>b.onclick=()=>openPlan(data.plans.find(p=>p.id===b.dataset.openPlan)));host.querySelectorAll('[data-create]').forEach(b=>b.onclick=()=>formPlan(null,b.dataset.create==='proposal'));}
function chatSignature(messages) {
  return messages.map((message) => `${message.seq || 'local'}:${message.id}`).join('|');
}

function renderChat(host) {
  host.innerHTML = `
    <div class="page-heading chat-heading"><span class="eyebrow">EL GRUPO, EN TIEMPO REAL</span><h1>Chat</h1><p>Mensajes de la cuadrilla y enlaces a los planes.</p></div>
    <div class="chat-log" id="chat-log"></div>
    <form id="chat-form" class="chat-compose"><textarea name="text" rows="1" placeholder="Escribe un mensaje…" aria-label="Mensaje"></textarea><button type="submit" aria-label="Enviar">➤</button></form>`;
  updateChatLog();
  markChatRead();
  $('chat-form').onsubmit = (event) => {
    event.preventDefault();
    const input = event.currentTarget.elements.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendChat(text, null);
  };
}

function updateChatLog() {
  if (tab !== 'chat') return;
  const log = $('chat-log');
  if (!log) return;
  const signature = chatSignature(chatItems.filter((message) => !message.planId));
  if (log.dataset.signature === signature) return;
  const wasAtBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  const days = new Map();
  chatItems.filter((message) => !message.planId).forEach((message) => {
    const day = new Date(message.at).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(message);
  });
  log.innerHTML = [...days.entries()].map(([day, messages]) => `
    <div class="day-divider"><span>${esc(day)}</span></div>${messages.map(messageHTML).join('')}`).join('')
    || '<div class="chat-empty">👋<p>Rompe el hielo. ¿Qué plan proponemos?</p></div>';
  log.dataset.signature = signature;
  log.querySelectorAll('[data-open-plan]').forEach((link) => {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      openPlan(data.plans.find((plan) => plan.id === link.dataset.openPlan));
    });
  });
  if (wasAtBottom) log.scrollTop = log.scrollHeight;
}

function latestChatSeq() {
  return chatItems.reduce((highest, message) => Math.max(highest, Number(message.seq) || 0), 0);
}

function persistChat() {
  chatItems = chatItems.slice().sort((a, b) => (a.seq || Number.MAX_SAFE_INTEGER) - (b.seq || Number.MAX_SAFE_INTEGER)).slice(-1500);
  write('bingapp:chat', chatItems);
}

function updateUnread() {
  unread = chatItems.filter((message) => Number(message.seq) > chatRead && message.by !== meId).length;
  const indicator = $('unread-dot');
  if (indicator) {
    indicator.hidden = unread === 0;
    indicator.dataset.count = unread > 99 ? '99+' : String(unread);
    indicator.setAttribute('aria-label', unread ? `${unread} mensajes sin leer` : 'Sin mensajes sin leer');
  }
}

function markChatRead() {
  chatRead = latestChatSeq();
  localStorage.setItem(CHAT_READ_KEY, String(chatRead));
  updateUnread();
}

function updatePlanThread(planId) {
  const sheet = document.querySelector(`.sheet[data-plan-id="${planId}"]`);
  const thread = sheet?.querySelector('#plan-chat');
  if (!thread) return;
  const messages = chatItems.filter((message) => message.planId === planId);
  const signature = chatSignature(messages);
  if (thread.dataset.signature === signature) return;
  const wasAtBottom = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48;
  thread.innerHTML = messages.map(messageHTML).join('') || '<p class="muted small">Aún no hay mensajes.</p>';
  thread.dataset.signature = signature;
  if (wasAtBottom) thread.scrollTop = thread.scrollHeight;
}

function messageHTML(m){const author=member(m.by), own=m.by===meId;return `<div class="message ${own?'mine':''}"><span class="avatar tiny" style="--avatar:${esc(safeColor(author?.color))}">${esc(safeEmoji(author?.emoji))}</span><div class="bubble"><small>${esc(safeName(author?.name) || 'Alguien')} · ${new Date(m.at).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'})}</small><p>${esc(m.text)}</p>${m.planId?`<a href="#" data-open-plan="${esc(m.planId)}">Ver plan</a>`:''}</div></div>`;}
function renderGroup(host) {
  const expenses = data.plans
    .filter((plan) => !plan.deleted)
    .flatMap((plan) => (plan.expenses || []).filter((expense) => !expense.deleted));
  const balances = settle(expenses);
  const members = data.members;
  host.innerHTML = `
    <div class="page-heading"><span class="eyebrow">LA CUADRILLA</span><h1>${esc(account.name)}</h1><p>${members.length} ${members.length === 1 ? 'persona' : 'personas'} · aquí se cuecen los planes.</p></div>
    <section class="list-section"><div class="section-title-row"><h2>Miembros</h2><button class="text-btn" id="edit-profile">Editar mi perfil</button></div>
      <div class="member-list">${members.map((person) => `
        <div class="member-row"><span class="avatar" style="--avatar:${esc(safeColor(person.color))}">${esc(safeEmoji(person.emoji))}</span><b>${esc(safeName(person.name))}</b>${person.id === meId ? '<small>Tú</small>' : ''}</div>`).join('') || '<p class="muted">Aún no hay miembros.</p>'}</div>
    </section>
    <section class="list-section"><div class="section-title-row"><h2>Bote de la cuadrilla</h2><span class="muted">${expenses.length} gastos</span></div>
      <div class="balance-card">${balances.people.map((person) => `
        <div class="balance-row"><span>${esc(person.name)}</span><b class="${person.value >= 0 ? 'positive' : 'negative'}">${person.value >= 0 ? 'le deben' : 'debe'} ${money(Math.abs(person.value))}</b></div>`).join('') || '<p class="muted">Los gastos que añadáis a cada plan aparecerán aquí.</p>'}</div>
      ${balances.transfers.length ? `<h3 class="settlement-heading">Para saldar cuentas</h3><div class="settlement-list">${balances.transfers.map((transfer) => `<p>${esc(transfer.from)} paga a ${esc(transfer.to)} <b>${money(transfer.amount)}</b></p>`).join('')}</div>` : ''}
    </section>`;
  $('edit-profile').onclick = () => profileSheet();
}

function money(amount) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
}

function settle(expenses) {
  const balances = new Map(data.members.map((person) => [person.id, 0]));
  for (const expense of expenses) {
    const amount = Number(expense.amount) || 0;
    const people = expense.between?.length ? expense.between : [...balances.keys()];
    if (!people.length) continue;
    balances.set(expense.paidBy, (balances.get(expense.paidBy) || 0) + amount);
    for (const personId of people) {
      balances.set(personId, (balances.get(personId) || 0) - amount / people.length);
    }
  }
  const people = [...balances.entries()]
    .map(([id, value]) => ({ id, name: safeName(member(id)?.name) || 'Miembro', value: Math.round(value * 100) / 100 }))
    .sort((a, b) => b.value - a.value);
  const debtors = people.filter((person) => person.value < -0.005).map((person) => ({ ...person, amount: -person.value }));
  const creditors = people.filter((person) => person.value > 0.005).map((person) => ({ ...person, amount: person.value }));
  const transfers = [];
  let debtorIndex = 0;
  let creditorIndex = 0;
  while (debtorIndex < debtors.length && creditorIndex < creditors.length) {
    const amount = Math.min(debtors[debtorIndex].amount, creditors[creditorIndex].amount);
    if (amount >= 0.01) {
      transfers.push({
        from: debtors[debtorIndex].name,
        to: creditors[creditorIndex].name,
        amount: Math.round(amount * 100) / 100,
      });
    }
    debtors[debtorIndex].amount -= amount;
    creditors[creditorIndex].amount -= amount;
    if (debtors[debtorIndex].amount < 0.01) debtorIndex += 1;
    if (creditors[creditorIndex].amount < 0.01) creditorIndex += 1;
  }
  return { people, transfers };
}

function profileSheet() {
  const person = me();
  const sheet = openSheet('Mi perfil', `<form id="profile-form" class="form-grid">${textField('Nombre', safeName(person?.name))}<label class="field">Emoji<input name="emoji" value="${esc(safeEmoji(person?.emoji))}" maxlength="8"></label><label class="field">Color<input name="color" type="color" value="${esc(safeColor(person?.color))}"></label><button class="primary-btn wide">Guardar perfil</button></form>`);
  sheet.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    Object.assign(person, {
      name: safeName(formData.get('name')),
      emoji: safeEmoji(formData.get('emoji')),
      color: safeColor(formData.get('color')),
      updatedAt: Date.now(),
    });
    persist();
    sheet.closest('.sheet-backdrop').remove();
    render();
  };
}
function openPlan(plan) {
  if (!plan) return;
  const id = plan.id;
  const cur = () => data.plans.find((item) => item.id === id);
  const p = cur();
  if (!p) return;
  activePlan = id;
  const missing = data.members.filter((person) => !p.rsvp?.[person.id]);
    const link = /^https:\/\//i.test(p.link || '') ? p.link : '';
  const payers = data.members.map((person) => `<option value="${esc(person.id)}" ${person.id === meId ? 'selected' : ''}>${esc(safeName(person.name))}</option>`).join('');
  const splitMembers = data.members.map((person) => `<label class="split-member"><input type="checkbox" name="between" value="${esc(person.id)}" checked><span>${esc(safeName(person.name))}</span></label>`).join('');
  const body = `
    <div class="detail-hero"><span>${esc(EMOJIS[p.category] || '✨')}</span><div><b>${fmtDate(p.date)}${p.time ? ` · ${esc(p.time)}` : ''}</b><small>${esc(p.place?.name || 'Lugar por decidir')}</small></div></div>
    ${link ? `<p class="detail-link"><a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(link)}</a></p>` : ''}
    <div class="detail-actions"><button class="ghost-btn" data-action="edit">Editar</button><button class="ghost-btn" data-action="share">Compartir</button><button class="ghost-btn" data-action="ics">Añadir al calendario</button></div>
    <h3>Entradas y adjuntos</h3><div class="attachment-list" id="attachment-list"></div><label class="file-pick ghost-btn">＋ Adjuntar PDF o imagen<input id="attachment-input" type="file" accept="application/pdf,image/*" hidden></label>
    <h3>¿Quién se apunta?</h3><div class="rsvp-list">${data.members.map((person) => `<div class="rsvp-row"><span class="avatar tiny" style="--avatar:${esc(safeColor(person.color))}">${esc(safeEmoji(person.emoji))}</span><span>${esc(safeName(person.name))}</span>${person.id === meId ? `<select data-rsvp-select aria-label="Tu respuesta"><option value="">Responder…</option><option value="si" ${p.rsvp?.[person.id]?.v === 'si' ? 'selected' : ''}>Voy</option><option value="quiza" ${p.rsvp?.[person.id]?.v === 'quiza' ? 'selected' : ''}>Quizá</option><option value="no" ${p.rsvp?.[person.id]?.v === 'no' ? 'selected' : ''}>No voy</option></select>` : `<b>${p.rsvp?.[person.id]?.v === 'si' ? 'Voy' : p.rsvp?.[person.id]?.v === 'quiza' ? 'Quizá' : p.rsvp?.[person.id]?.v === 'no' ? 'No voy' : '—'}</b>`}</div>`).join('')}</div>
    <p class="muted small">${missing.length ? `Faltan por responder: ${missing.map((person) => esc(safeName(person.name))).join(', ')}` : '¡Ya ha respondido todo el mundo!'}</p>
    ${p.notes ? `<p class="notes-box">${esc(p.notes)}</p>` : ''}
    <h3>Quién lleva qué</h3><div class="checklist" id="checklist"></div><form class="inline-add" id="check-form"><input name="text" placeholder="Añadir algo que llevar" aria-label="Tarea"><button type="submit" aria-label="Añadir tarea">＋</button></form>
    <h3>Gastos del plan</h3><div id="expense-list"></div><form class="expense-form" id="expense-form"><input name="concept" placeholder="Concepto" aria-label="Concepto"><input name="amount" type="number" step="0.01" min="0" placeholder="€" aria-label="Importe"><label class="field">Pagó<select name="paidBy">${payers}</select></label><fieldset class="split-field"><legend>Repartir entre</legend>${splitMembers}</fieldset><button class="ghost-btn" type="submit">Añadir gasto</button></form>
    <h3>Chat del plan</h3><div class="plan-chat" id="plan-chat"></div><form class="inline-add" id="plan-chat-form"><input name="text" placeholder="Escribe al hilo" aria-label="Mensaje"><button type="submit" aria-label="Enviar mensaje">➤</button></form>
    <button class="danger-btn" data-action="delete">Borrar plan</button>`;
  const sheet = openSheet(p.title, body, 'tall');
  sheet.dataset.planId = id;

  const renderParts = () => {
    const current = cur();
    if (!current || !sheet.isConnected) return;
    const alive = (field) => (current[field] || []).filter((item) => !item.deleted);
    sheet.querySelector('#attachment-list').innerHTML = alive('attachments').map((item) => `<div class="attachment-row"><button type="button" class="attachment-open" data-attachment="${esc(item.id)}">📎 ${esc(item.name)} <small>${(item.size / 1048576).toFixed(1)} MB</small></button><button type="button" class="attachment-delete" data-delete-attachment="${esc(item.id)}" aria-label="Borrar ${esc(item.name)}">×</button></div>`).join('') || '<p class="muted small">Todavía no hay entradas adjuntas.</p>';
    sheet.querySelector('#checklist').innerHTML = alive('checklist').map((item) => `<div class="check-row"><input type="checkbox" data-check="${esc(item.id)}" ${item.done ? 'checked' : ''} aria-label="Marcar ${esc(item.text)}"><span>${esc(item.text)}</span><small>${esc(safeName(member(item.by)?.name))}</small><button type="button" class="delete-item" data-delete-check="${esc(item.id)}" aria-label="Borrar ${esc(item.text)}">×</button></div>`).join('') || '<p class="muted small">No hay nada pendiente de llevar.</p>';
    sheet.querySelector('#expense-list').innerHTML = alive('expenses').map((item) => `<div class="expense-line"><span>${esc(item.concept)} · ${money(item.amount)} <small>pagó ${esc(safeName(member(item.paidBy)?.name))}; ${(item.between || []).map((memberId) => esc(safeName(member(memberId)?.name))).join(', ')}</small></span><button type="button" class="delete-item" data-delete-expense="${esc(item.id)}" aria-label="Borrar gasto ${esc(item.concept)}">×</button></div>`).join('') || '<p class="muted small">Todavía no hay gastos.</p>';
    sheet.querySelector('#plan-chat').innerHTML = chatItems.filter((message) => message.planId === id).map(messageHTML).join('') || '<p class="muted small">Aún no hay mensajes.</p>';
  };
  renderParts();

  sheet.querySelector('#attachment-input').onchange = async (event) => {
    const file = event.currentTarget.files[0];
    if (!file) return;
    try {
      await putAttachment(cur(), file);
      renderParts();
    } catch (error) {
      toast(error.message || errorMessage(error));
    }
  };
  sheet.querySelector('#attachment-list').onclick = async (event) => {
    const openButton = event.target.closest('[data-attachment]');
    const removeButton = event.target.closest('[data-delete-attachment]');
    const current = cur();
    if (!current) return;
    if (openButton) {
      const attachment = current.attachments.find((item) => item.id === openButton.dataset.attachment);
      if (!attachment) return;
      try {
        const blob = await getAttachment(attachment);
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank', 'noopener');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } catch (_) {
        toast('No se pudo abrir el archivo adjunto.');
      }
    }
    if (removeButton) {
      const attachment = current.attachments.find((item) => item.id === removeButton.dataset.deleteAttachment);
      if (!attachment || !confirm(`¿Borrar «${attachment.name}»?`)) return;
      try { await api('att-del', { id: attachment.id }); } catch (_) { toast('No se pudo borrar el adjunto del servidor.'); return; }
      const latestPlan = cur();
      const latestAttachment = latestPlan?.attachments.find((item) => item.id === attachment.id);
      if (!latestAttachment) return;
      latestAttachment.deleted = true;
      latestAttachment.at = Date.now();
      latestPlan.updatedAt = latestAttachment.at;
      await deleteAttachmentCache(attachment.id);
      persist();
      renderParts();
    }
  };
  sheet.querySelector('[data-rsvp-select]')?.addEventListener('change', (event) => {
    const current = cur();
    if (!current) return;
    current.rsvp = { ...current.rsvp, [meId]: { v: event.target.value, at: Date.now() } };
    current.updatedAt = Date.now();
    persist();
    refreshOpenPlan();
  });
  sheet.querySelector('#check-form').onsubmit = (event) => {
    event.preventDefault();
    const text = event.currentTarget.elements.text.value.trim();
    const current = cur();
    if (!current || !text) return;
    current.checklist.push({ id: uid(), text, by: meId, done: false, at: Date.now() });
    current.updatedAt = Date.now();
    persist();
    renderParts();
    event.currentTarget.reset();
  };
  sheet.querySelector('#checklist').addEventListener('change', (event) => {
    if (!event.target.matches('[data-check]')) return;
    const current = cur();
    const item = current?.checklist.find((entry) => entry.id === event.target.dataset.check);
    if (!item) return;
    item.done = event.target.checked;
    item.at = Date.now();
    current.updatedAt = item.at;
    persist();
  });
  sheet.querySelector('#checklist').addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-check]');
    if (!button || !confirm('¿Borrar esta tarea de la lista?')) return;
    const current = cur();
    const item = current?.checklist.find((entry) => entry.id === button.dataset.deleteCheck);
    if (!item) return;
    item.deleted = true;
    item.at = Date.now();
    current.updatedAt = item.at;
    persist();
    renderParts();
  });
  sheet.querySelector('#expense-form').onsubmit = (event) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const amount = Number(formData.get('amount'));
    const concept = String(formData.get('concept') || '').trim();
    const between = [...event.currentTarget.querySelectorAll('[name="between"]:checked')].map((input) => input.value);
    const current = cur();
    if (!current || !concept || amount <= 0 || !between.length) return toast('Indica concepto, importe y al menos una persona.');
    current.expenses.push({ id: uid(), concept, amount, paidBy: formData.get('paidBy') || meId, between, at: Date.now() });
    current.updatedAt = Date.now();
    persist();
    renderParts();
    event.currentTarget.reset();
    event.currentTarget.querySelector('[name="paidBy"]').value = meId;
    event.currentTarget.querySelectorAll('[name="between"]').forEach((input) => { input.checked = true; });
  };
  sheet.querySelector('#expense-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-delete-expense]');
    if (!button || !confirm('¿Borrar este gasto?')) return;
    const current = cur();
    const item = current?.expenses.find((entry) => entry.id === button.dataset.deleteExpense);
    if (!item) return;
    item.deleted = true;
    item.at = Date.now();
    current.updatedAt = item.at;
    persist();
    renderParts();
  });
  sheet.querySelector('#plan-chat-form').onsubmit = (event) => {
    event.preventDefault();
    const input = event.currentTarget.elements.text;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    sendChat(text, id);
  };
  sheet.querySelector('[data-action="edit"]').onclick = () => {
    const current = cur();
    if (!current) return;
    sheet.closest('.sheet-backdrop').remove();
    formPlan(current);
  };
  sheet.querySelector('[data-action="delete"]').onclick = () => {
    const current = cur();
    if (!current || !confirm('¿Borrar este plan para toda la cuadrilla?')) return;
    current.deleted = true;
    current.updatedAt = Date.now();
    persist();
    sheet.closest('.sheet-backdrop').remove();
    render();
  };
  sheet.querySelector('[data-action="share"]').onclick = () => {
    const current = cur();
    if (!current) return;
    const text = `${EMOJIS[current.category] || '✨'} ${current.title} · ${fmtDate(current.date)}${current.time ? ` a las ${current.time}` : ''}${current.place?.name ? ` · 📍 ${current.place.name}` : ''}`;
    if (navigator.share) navigator.share({ title: current.title, text }).catch(() => {});
    else navigator.clipboard?.writeText(text).then(() => toast('Plan copiado'));
  };
  sheet.querySelector('[data-action="ics"]').onclick = () => {
    const current = cur();
    if (current) downloadICS(current);
  };
}

function escapeICS(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function downloadICS(plan) {
  const date = (plan.date || today()).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const startTime = plan.time || '';
  const startLines = startTime
    ? [`DTSTART:${date}T${startTime.replace(':', '')}00`]
    : [`DTSTART;VALUE=DATE:${date}`];
  let endLine;
  if (startTime) {
    const [hour, minute] = startTime.split(':').map(Number);
    const end = new Date(`${plan.date || today()}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`);
    end.setHours(end.getHours() + 2);
    endLine = `DTEND:${localISO(end).replace(/-/g, '')}T${String(end.getHours()).padStart(2, '0')}${String(end.getMinutes()).padStart(2, '0')}00`;
  } else {
    const end = new Date(`${plan.date || today()}T12:00:00`);
    end.setDate(end.getDate() + 1);
    endLine = `DTEND;VALUE=DATE:${localISO(end).replace(/-/g, '')}`;
  }
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//BingAPP//ES',
    'BEGIN:VEVENT',
    `UID:${escapeICS(plan.id)}@bingapp`,
    `DTSTAMP:${stamp}`,
    ...startLines,
    endLine,
    `SUMMARY:${escapeICS(plan.title)}`,
    `LOCATION:${escapeICS(plan.place?.name || '')}`,
    `DESCRIPTION:${escapeICS(plan.notes || '')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'plan.ics';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function attachmentDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('bingapp-att',1);req.onupgradeneeded=()=>req.result.createObjectStore('files');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function cacheAttachment(id,blob){try{const db=await attachmentDB();await new Promise((resolve,reject)=>{const tx=db.transaction('files','readwrite');tx.objectStore('files').put(blob,id);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});db.close();}catch(_){}}
async function readAttachmentCache(id){try{const db=await attachmentDB();const v=await new Promise((resolve,reject)=>{const r=db.transaction('files').objectStore('files').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return v;}catch(_){return null;}}
async function deleteAttachmentCache(id){try{const db=await attachmentDB();db.transaction('files','readwrite').objectStore('files').delete(id);db.close();}catch(_){}}
async function compressImage(file){if(!file.type.startsWith('image/'))return file;const bitmap=await createImageBitmap(file);const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return new Promise(resolve=>canvas.toBlob(b=>resolve(b||file),'image/jpeg',.82));}
async function putAttachment(plan, file) {
  if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
    throw new Error('Solo se admiten imágenes y PDF.');
  }
  if (file.size > 3.9 * 1024 * 1024) {
    throw new Error('El archivo supera el límite de 3,9 MB. Elige uno más pequeño.');
  }
  const planId = plan.id;
  const blob = await compressImage(file);
  const id = uid().replace(/[^a-z0-9]/gi, '').toLowerCase();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', unb64(account.key), 'AES-GCM', ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await blob.arrayBuffer());
  const encrypted = new Uint8Array(12 + ciphertext.byteLength);
  encrypted.set(iv);
  encrypted.set(new Uint8Array(ciphertext), 12);
  const encoded = b64(encrypted);
  const parts = encoded.match(/.{1,680000}/g) || [];
  if (parts.length > 8) {
    throw new Error('El archivo cifrado ocupa más de 8 partes. Elige uno más pequeño.');
  }
  for (let index = 0; index < parts.length; index += 1) {
    await api('att-put', { id, i: index, n: parts.length, data: parts[index] });
  }
  await cacheAttachment(id, blob);
  const currentPlan = data.plans.find((item) => item.id === planId);
  if (!currentPlan) return;
  const at = Date.now();
  currentPlan.attachments.push({
    id,
    name: file.name,
    type: file.type.startsWith('image/') ? 'image/jpeg' : 'application/pdf',
    size: blob.size,
    n: parts.length,
    by: meId,
    at,
  });
  currentPlan.updatedAt = at;
  persist();
  toast('Adjunto cifrado y guardado');
}
async function getAttachment(meta){let cached=await readAttachmentCache(meta.id);if(cached)return cached;let encoded='';for(let i=0;i<meta.n;i++){const part=await api('att-get',{id:meta.id,i});encoded+=part.data;}const bytes=unb64(encoded),iv=bytes.slice(0,12),ct=bytes.slice(12),key=await crypto.subtle.importKey('raw',unb64(account.key),'AES-GCM',['decrypt']);const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,ct);cached=new Blob([plain],{type:meta.type});await cacheAttachment(meta.id,cached);return cached;}
function addSheet(){const body=`<div class="create-options"><button data-new="plan"><span>🗓️</span><b>Crear un plan</b><small>Ya tiene fecha y hora</small></button><button data-new="proposal"><span>💡</span><b>Proponer un plan</b><small>Que la cuadrilla elija fecha</small></button></div>`;const s=openSheet('¿Qué montamos?',body);s.querySelectorAll('[data-new]').forEach(b=>b.onclick=()=>{s.closest('.sheet-backdrop').remove();formPlan(null,b.dataset.new==='proposal');});}
// ---------- Menú ⋯ (mismo estilo que el resto de apps: iconos de línea e Información al final) ----------
const ICONS = {
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  group: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19v-1.2A4.8 4.8 0 0 1 8.3 13h1.4a4.8 4.8 0 0 1 4.8 4.8V19M16 5.5a3 3 0 0 1 0 5.8M16.5 13a4 4 0 0 1 4 4V19"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.9 1.2-1.8-.5-1-.1-2.2 1.1-2.2H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5"/><path d="M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  load: '<path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9"/><path d="M4.5 16v2.5A1.5 1.5 0 0 0 6 20h12a1.5 1.5 0 0 0 1.5-1.5V16"/>',
  logout: '<path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14"/><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.2-2.5 3.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".6" fill="currentColor"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M7.5 3v4M16.5 3v4M3.5 10h17"/>',
  vote: '<path d="M12 3.5 21 12l-9 8.5L3 12z"/><path d="M12 8.5v5M12 16.5h.01"/>',
  chat: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9a2.5 2.5 0 0 1-2.5 2.5H10l-5.5 4v-4.1A2.5 2.5 0 0 1 4 14.5z"/><path d="M8 8h8M8 12h5"/>',
  wallet: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17M15.5 14.5h2"/>',
  share: '<path d="M12 3.5v11M8 7.5l4-4 4 4"/><path d="M7 10.5H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1"/>',
  more: '<circle cx="12" cy="5.5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="18.5" r="1.5" fill="currentColor"/>',
  add: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
const icon = (name, size = 22) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

function openMenu() {
  const menu = $('menu');
  if (!menu.hidden) { closeMenu(); return; }
  const items = [
    ...(account ? [
      ...(me() ? [{ label: 'Mi perfil', icon: 'user', action: 'profile' }] : []),
      { label: 'Cuadrilla e invitación', icon: 'group', action: 'group' },
    ] : []),
    { label: 'Opciones de visualización', icon: 'palette', action: 'display' },
    ...(account ? [
      { label: 'Exportar copia', icon: 'save', action: 'export' },
      { label: 'Importar copia', icon: 'load', action: 'import' },
    ] : []),
    { label: 'Instrucciones de uso', icon: 'help', action: 'help' },
    { label: 'Información', icon: 'info', action: 'info' },
    ...(account ? [{ label: 'Cerrar sesión', icon: 'logout', action: 'logout', danger: true }] : []),
  ];
  menu.innerHTML = items.map((m, i) =>
    `<button class="menu-item${m.danger ? ' danger' : ''}" role="menuitem" type="button" data-i="${i}">${icon(m.icon, 20)}<span>${m.label}</span></button>`).join('');
  menu.querySelectorAll('.menu-item').forEach((b) => b.addEventListener('click', () => {
    const m = items[b.dataset.i];
    closeMenu();
    trackLabel(m.label);
    menuAction(m.action);
  }));
  const r = $('menu-btn').getBoundingClientRect();
  menu.style.top = `${r.bottom + 6}px`;
  menu.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  menu.hidden = false;
  $('menu-btn').setAttribute('aria-expanded', 'true');
}
function closeMenu() {
  $('menu').hidden = true;
  $('menu-btn').setAttribute('aria-expanded', 'false');
}
window.addEventListener('resize', closeMenu);
function menuAction(action) {
  if (action === 'profile') profileSheet();
  if (action === 'display') displaySheet();
  if (action === 'export') exportBackup();
  if (action === 'import') $('import-input').click();
  if (action === 'logout') logout();
  if (action === 'group') groupSheet();
  if (action === 'help') openHelpSheet();
  if (action === 'info') openInfoSheet();
}

function logout() {
  if (!confirm('¿Cerrar sesión y borrar los datos guardados en este dispositivo?')) return;
  clearTimeout(pushTimer);
  for (const key of [SESSION_KEY, ME_KEY, STORAGE_KEY, 'bingapp:chat', 'bingapp:chatSeq', CHAT_READ_KEY, CHAT_QUEUE_KEY]) {
    localStorage.removeItem(key);
  }
  data.members.length = 0;
  data.plans.length = 0;
  chatItems = [];
  chatRead = 0;
  unread = 0;
  account = null;
  meId = null;
  activePlan = null;
  updateUnread();
  indexedDB.deleteDatabase('bingapp-att');
  document.querySelector('.sheet-backdrop')?.remove();
  showLogin();
}
// ---------- Hojas con el estilo del resto de apps (título, contenido y botón Listo) ----------
function newSheet(center = false) {
  document.querySelector('.sheet-backdrop')?.remove();
  const back = document.createElement('div');
  back.className = `sheet-backdrop${center ? ' center' : ''}`;
  document.body.append(back);
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  return back;
}
const closeSheet = () => document.querySelector('.sheet-backdrop')?.remove();

// ---------- Opciones de visualización: solo el modo (oscuro, claro o automático) ----------
function displaySheet() {
  const back = newSheet();
  const draw = () => {
    back.innerHTML = `
      <div class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Opciones de visualización">
        <h2 class="sheet-title">Opciones de visualización</h2>
        <p class="opt-label">Modo</p>
        <div class="seg" role="group" aria-label="Modo">
          ${[['dark', 'Oscuro'], ['light', 'Claro'], ['auto', 'Automático']].map(([v, l]) =>
            `<button type="button" data-theme-opt="${v}" class="${displayPrefs.theme === v ? 'on' : ''}" aria-pressed="${displayPrefs.theme === v}">${l}</button>`).join('')}
        </div>
        <p class="muted small">${displayPrefs.theme === 'auto' ? 'Sigue el modo claro u oscuro del sistema.' : '&nbsp;'}</p>
        <div class="sheet-actions"><button class="done-btn" type="button">Listo</button></div>
      </div>`;
    back.querySelectorAll('[data-theme-opt]').forEach((b) => b.addEventListener('click', () => {
      applyDisplay({ theme: b.dataset.themeOpt });
      write(DISPLAY_KEY, displayPrefs);
      draw();
    }));
    back.querySelector('.done-btn').addEventListener('click', closeSheet);
  };
  draw();
}

// ---------- Información (menú ⋯) ----------
function openInfoSheet() {
  const back = newSheet(true);
  back.innerHTML = `
    <div class="sheet fam-sheet" role="dialog" aria-modal="true" aria-label="Información">
      <span class="install-logo">${window.BingLogo?.svg?.(56) || ''}</span>
      <h2 class="sheet-title">BingAPP</h2>
      <p class="small muted">Versión ${APP_VERSION} · by OmT Finance</p>
      <p class="small">Los planes de la cuadrilla en un solo sitio: fechas, lugares, entradas, propuestas para votar, chat y el bote de gastos con quién debe a quién.</p>
      <p class="small muted">Todo se cifra en este dispositivo con la contraseña de la cuadrilla antes de sincronizarse: el servidor solo guarda datos cifrados que no puede leer.</p>
      <div class="sheet-actions"><button type="button" class="done-btn">Cerrar</button></div>
    </div>`;
  back.querySelector('.done-btn').addEventListener('click', closeSheet);
}

// ---------- Instrucciones de uso (menú ⋯) ----------
// Textos fijos. Cada apartado se abre y se cierra tocándolo; los abiertos se recuerdan mientras la app esté abierta.
const HELP = [
  { icon: 'info', title: 'Primeros pasos', items: [
    '<b>Instálala en el móvil</b> para abrirla como una app más: en el iPhone o iPad, desde Safari, botón Compartir › <b>Añadir a pantalla de inicio</b>; en Android, desde Chrome, menú ⋮ › <b>Instalar aplicación</b>.',
    'Entra en tu cuadrilla con su <b>nombre y la contraseña compartida</b>. Para crear una nueva hace falta la clave de registro.',
    'Después elige <b>quién eres</b>: nombre, emoji y color. Lo puedes cambiar en ⋯ › <b>Mi perfil</b>.',
    'Para invitar a alguien: ⋯ › <b>Cuadrilla e invitación</b>. La contraseña pásala siempre por privado.',
  ] },
  { icon: 'calendar', title: 'Planes', items: [
    'Con el botón <b>+</b> creas un plan con fecha o una propuesta para que la cuadrilla elija.',
    'La lista se ordena por <b>Esta semana</b>, <b>Este mes</b>, <b>Más adelante</b> y <b>Sin fecha</b>; los pasados quedan en <b>Ya vividos</b>.',
    'En cada plan: lugar (pega el enlace de Google Maps o Apple Maps), notas, <b>Voy / Quizá / No voy</b>, entradas en PDF o imagen, quién lleva qué y gastos.',
    'Desde el plan puedes <b>añadirlo al calendario</b> o compartirlo.',
  ] },
  { icon: 'vote', title: 'Propuestas', items: [
    'Cada uno marca las fechas que le vienen bien, como en un Doodle, y pulsa <b>Me apunto</b>.',
    'Cuando esté claro, <b>Convertir en plan</b> lo pasa a la lista de planes con la fecha elegida.',
  ] },
  { icon: 'chat', title: 'Chat', items: [
    'Hay un chat <b>general</b> y un hilo por cada plan. El número en la pestaña indica los mensajes sin leer.',
  ] },
  { icon: 'wallet', title: 'Cuadrilla y gastos', items: [
    'En <b>Cuadrilla</b> ves a los miembros y el <b>bote</b>: lo que ha pagado cada uno y quién debe a quién.',
    'Los gastos se apuntan dentro de cada plan y se reparten entre quienes elijas.',
    'Con ⋯ › <b>Exportar copia</b> guardas un archivo con los planes; <b>Importar copia</b> lo recupera.',
  ] },
];
const helpOpen = new Set();
function openHelpSheet() {
  const back = newSheet();
  back.innerHTML = `
    <div class="sheet fam-sheet help-sheet" role="dialog" aria-modal="true" aria-label="Instrucciones de uso">
      <h2 class="sheet-title">Instrucciones de uso</h2>
      <p class="muted small">Toca cada apartado para ver cómo funciona.</p>
      <div class="help-list">${HELP.map((h, i) => `
        <details class="help-sec" data-h="${i}" ${helpOpen.has(i) ? 'open' : ''}>
          <summary><span class="help-icon">${icon(h.icon, 20)}</span><b>${h.title}</b><span class="help-chev">${icon('chevron', 18)}</span></summary>
          <ul>${h.items.map((t) => `<li>${t}</li>`).join('')}</ul>
        </details>`).join('')}
      </div>
      <div class="sheet-actions"><button class="done-btn" type="button">Listo</button></div>
    </div>`;
  back.querySelector('.done-btn').addEventListener('click', closeSheet);
  back.querySelectorAll('.help-sec').forEach((d) => d.addEventListener('toggle', () => {
    const i = Number(d.dataset.h);
    if (d.open) helpOpen.add(i); else helpOpen.delete(i);
  }));
}

// ---------- Pantalla de inicio ----------
// Sin botón Entrar: el icono aparece, se dibuja la entrada, entran los tres amigos y lo recorre un brillo;
// luego se pasa sola a la app con la transición de cristal, como en las demás apps. La espera acaba cuando
// el brillo lo ha recorrido una vez: si se cambian los tiempos de .lg-shine en logo.css, cambiarlos aquí.
const SHINE_DELAY_MS = 900, SHINE_CYCLE_MS = 2400;
const SPLASH_HOLD_MS = SHINE_DELAY_MS + SHINE_CYCLE_MS * 0.41 + 100;
const SPLASH_OUT_MS = 700;
function enterApp() {
  const body = document.body;
  if (!$('splash') || body.classList.contains('entering')) return;
  body.classList.add('entering');
  setTimeout(() => {
    $('splash').remove();
    body.classList.remove('booting', 'entering');
    maybeShowInstallHint();
  }, SPLASH_OUT_MS);
}

// ---------- Aviso: añadir a la pantalla de inicio (solo móvil y tablet) ----------
const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function maybeShowInstallHint() {
  if (!(isIOS || isAndroid) || isStandalone()) return;
  if (read(INSTALL_HINT_KEY, null) === 'off') return;
  if (document.querySelector('.sheet-backdrop')) return;
  const steps = isIOS
    ? [
        ['share', 'Pulsa el botón <b>Compartir</b> de Safari (abajo en el iPhone, arriba en el iPad).'],
        ['add', 'Desliza hacia abajo y elige <b>Añadir a pantalla de inicio</b>.'],
        ['check', 'Pulsa <b>Añadir</b>. El icono de BingAPP aparecerá junto a tus apps.'],
      ]
    : [
        ['more', 'Pulsa el menú <b>⋮</b> de Chrome, arriba a la derecha.'],
        ['add', 'Elige <b>Añadir a pantalla de inicio</b> o <b>Instalar aplicación</b>.'],
        ['check', 'Confirma con <b>Instalar</b>. El icono de BingAPP aparecerá junto a tus apps.'],
      ];
  const back = newSheet(true);
  back.innerHTML = `
    <div class="sheet fam-sheet install-sheet" role="dialog" aria-modal="true" aria-labelledby="install-title">
      <span class="install-logo">${window.BingLogo?.svg?.(56) || ''}</span>
      <h2 class="sheet-title" id="install-title">Añade BingAPP a tu pantalla de inicio</h2>
      <p class="muted small">Así la abrirás como una app más, a pantalla completa y con un solo toque.</p>
      <ol class="install-steps">
        ${steps.map(([ic, text]) => `<li><span class="step-icon">${icon(ic, 20)}</span><span>${text}</span></li>`).join('')}
      </ol>
      <div class="install-footer">
        <label class="no-more"><input type="checkbox" id="install-no-more" /> No mostrar más</label>
        <button class="done-btn" type="button" id="install-ok">Aceptar</button>
      </div>
    </div>`;
  back.querySelector('#install-ok').addEventListener('click', () => {
    if (back.querySelector('#install-no-more').checked) write(INSTALL_HINT_KEY, 'off');
    closeSheet();
  });
}

const systemScheme = matchMedia('(prefers-color-scheme: light)');
function applyDisplay(preferences) {
  displayPrefs = { theme: ['auto', 'light', 'dark'].includes(preferences?.theme) ? preferences.theme : 'auto' };
  document.documentElement.dataset.ui = 'apple';
  applyThemePreference();
}
function applyThemePreference() {
  const theme = displayPrefs.theme === 'auto' ? (systemScheme.matches ? 'light' : 'dark') : displayPrefs.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f2f2f7' : '#000000');
}
systemScheme.addEventListener('change', () => {
  if (displayPrefs.theme === 'auto') applyThemePreference();
});
function groupSheet(){const s=openSheet('Cuadrilla e invitación',`<p><b>${esc(account.name)}</b></p><p class="muted">Comparte este enlace y el nombre de la cuadrilla. La contraseña compartida, pásala en privado.</p><button class="primary-btn" id="invite">Compartir invitación</button><hr><p class="muted small">Las cuentas se sincronizan en segundo plano cuando hay conexión.</p>`);s.querySelector('#invite').onclick=()=>{const text=`Únete a mi cuadrilla «${account.name}» en BingAPP: ${location.href}\nPídeme la contraseña por privado.`;navigator.share?navigator.share({title:'Invitación a BingAPP',text}).catch(()=>{}):navigator.clipboard?.writeText(text).then(()=>toast('Invitación copiada'));};}
function exportBackup(){const blob=new Blob([JSON.stringify({members:data.members,plans:data.plans},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='bingapp-copia.json';a.click();URL.revokeObjectURL(a.href);}
$('import-input').addEventListener('change',async e=>{try{const obj=JSON.parse(await e.target.files[0].text());if(!Array.isArray(obj.members)||!Array.isArray(obj.plans))throw Error();data.members=obj.members.map((person)=>({...person,name:safeName(person.name),emoji:safeEmoji(person.emoji),color:safeColor(person.color)}));data.plans=obj.plans;persist();render();toast('Copia importada');}catch(_){toast('El archivo no parece una copia de BingAPP.');}e.target.value='';});

// Cifrado AES-GCM; la clave y la autenticación se derivan de la contraseña de grupo.
const enc=new TextEncoder(), dec=new TextDecoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/.{2}/g)||[],x=>parseInt(x,16));
const b64=b=>{let s='';new Uint8Array(b).forEach(x=>s+=String.fromCharCode(x));return btoa(s);};
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function sha256hex(s){return hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));}
async function derive(pass,salt){const base=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);return crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:ITERATIONS},base,256);}
async function encrypt(obj, acct = account) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', unb64(acct.key), 'AES-GCM', false, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
  const payload = new Uint8Array(iv.length + ciphertext.byteLength);
  payload.set(iv);
  payload.set(new Uint8Array(ciphertext), iv.length);
  return b64(payload);
}
async function decrypt(blob, acct = account) {
  const payload = unb64(blob);
  const iv = payload.slice(0, 12);
  const ciphertext = payload.slice(12);
  const key = await crypto.subtle.importKey('raw', unb64(acct.key), 'AES-GCM', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  return JSON.parse(dec.decode(plaintext));
}
async function api(action,extra={},acct=account){const res=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,group:acct.group,auth:acct.auth,...extra})});const out=await res.json().catch(()=>({}));if(!res.ok){const e=new Error(out.error||`http-${res.status}`);e.status=res.status;throw e;}return out;}
function errorMessage(e){return ({invite:'La clave de registro no es correcta.',exists:'Esa cuadrilla ya existe. Prueba a entrar.',auth:'Nombre de cuadrilla o contraseña incorrectos.','too-many':'Demasiados intentos. Espera un rato.','not-configured':'La nube todavía no está configurada.','storage':'No se pudo guardar en el servidor.','conflict':'Hay cambios simultáneos; se están fusionando.'})[e.message]||'No se pudo conectar. Comprueba tu conexión e inténtalo de nuevo.';}
function merge(a, b) {
  const membersById = new Map();
  for (const person of [...(a.members || []), ...(b.members || [])]) {
    const old = membersById.get(person.id);
    if (!old || (person.updatedAt || 0) > (old.updatedAt || 0)) {
      membersById.set(person.id, {
        ...person,
        name: safeName(person.name),
        emoji: safeEmoji(person.emoji),
        color: safeColor(person.color),
      });
    }
  }

  const plansById = new Map();
  for (const plan of [...(a.plans || []), ...(b.plans || [])]) {
    const old = plansById.get(plan.id);
    if (!old || (plan.updatedAt || 0) > (old.updatedAt || 0)) {
      plansById.set(plan.id, { ...plan });
    }
  }

  for (const [id, plan] of plansById) {
    const versions = [...(a.plans || []), ...(b.plans || [])].filter((item) => item.id === id);
    plan.rsvp = {};
    plan.votes = {};
    for (const version of versions) {
      for (const [memberId, response] of Object.entries(version.rsvp || {})) {
        if (!plan.rsvp[memberId] || (response.at || 0) > (plan.rsvp[memberId].at || 0)) {
          plan.rsvp[memberId] = response;
        }
      }
      for (const [memberId, vote] of Object.entries(version.votes || {})) {
        if (!plan.votes[memberId] || (vote.at || 0) > (plan.votes[memberId].at || 0)) {
          plan.votes[memberId] = vote;
        }
      }
    }

    for (const field of ['checklist', 'expenses', 'attachments']) {
      const entriesById = new Map();
      for (const entry of versions.flatMap((version) => version[field] || [])) {
        const previous = entriesById.get(entry.id);
        if (!previous || (entry.at || 0) > (previous.at || 0)) {
          entriesById.set(entry.id, entry);
        }
      }
      plan[field] = [...entriesById.values()];
    }
    if (versions.some((version) => version.deleted && (version.updatedAt || 0) >= (plan.updatedAt || 0))) {
      plan.deleted = true;
    }
  }
  return { members: [...membersById.values()], plans: [...plansById.values()] };
}

async function syncNow(interactive = false) {
  if (!account) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = true;
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const remote = await api('pull');
      revision = remote.rev || 0;
      const cloud = remote.blob ? await decrypt(remote.blob) : { members: [], plans: [] };
      const merged = merge(data, cloud);
      const changed = JSON.stringify(merged) !== JSON.stringify(data);
      if (changed) {
        data.members = merged.members;
        data.plans = merged.plans;
        write(STORAGE_KEY, data);
        if (!meId && data.members.length && !memberPickerOpen()) {
          chooseMember();
        } else if (tab === 'chat') {
          updateChatLog();
        } else {
          render();
        }
        refreshOpenPlan();
      }
      if (JSON.stringify(merged) === JSON.stringify(cloud)) break;
      try {
        const result = await api('push', { blob: await encrypt(merged), baseRev: revision });
        revision = result.rev;
        break;
      } catch (error) {
        if (error.status !== 409) throw error;
      }
    }
    await pullChat();
  } catch (error) {
    console.warn('BingAPP sync', error);
    if (interactive) toast(errorMessage(error));
  } finally {
    syncing = false;
    if (syncAgain) {
      syncAgain = false;
      queuePush();
    }
  }
}

function queuePush(){if(!account)return;clearTimeout(pushTimer);pushTimer=setTimeout(()=>syncNow(),1500);}
async function sendChat(text, planId) {
  if (!account || !meId) return;
  const message = { id: uid(), by: meId, text: String(text).slice(0, 4000), planId: planId || null, at: Date.now() };
  const queue = read(CHAT_QUEUE_KEY, []);
  queue.push(message);
  write(CHAT_QUEUE_KEY, queue);
  chatItems.push(message);
  persistChat();
  updateChatLog();
  updatePlanThread(planId);
  await flushChat();
}

async function flushChat() {
  const queue = read(CHAT_QUEUE_KEY, []);
  if (!queue.length || !account) return;
  while (queue.length) {
    const message = queue[0];
    try {
      const response = await api('chat-send', { msg: await encrypt(message) });
      const cached = chatItems.find((item) => item.id === message.id);
      if (cached) cached.seq = response.seq;
      queue.shift();
      write(CHAT_QUEUE_KEY, queue);
      persistChat();
    } catch (_) {
      break;
    }
  }
}

async function pullChat() {
  if (!account) return;
  await flushChat();
  let from = Number(localStorage.getItem('bingapp:chatSeq') || 0);
  let cacheChanged = false;
  try {
    let hasFullPage = true;
    while (hasFullPage) {
      const response = await api('chat-pull', { from });
      const messages = response.msgs || [];
      for (const item of messages) {
        const seq = Number(item.seq) || 0;
        // El cursor avanza incluso si un ciphertext antiguo o corrupto no se puede descifrar.
        from = Math.max(from, seq);
        try {
          const message = await decrypt(item.ct);
          message.seq = seq;
          const duplicate = chatItems.find((cached) => cached.id === message.id || cached.seq === seq);
          if (duplicate) {
            if (duplicate.seq !== seq) cacheChanged = true;
            Object.assign(duplicate, message);
          } else {
            chatItems.push(message);
            cacheChanged = true;
          }
        } catch (_) {
          // Se conserva el avance del cursor para que un mensaje corrupto no bloquee la paginación.
        }
      }
      localStorage.setItem('bingapp:chatSeq', String(from));
      hasFullPage = messages.length === 200;
    }
    if (cacheChanged) persistChat();
    updateUnread();
    updateChatLog();
    const openPlanSheet = document.querySelector('.sheet[data-plan-id]');
    if (openPlanSheet) updatePlanThread(openPlanSheet.dataset.planId);
  } catch (_) {
    // Se reintentará en el siguiente ciclo, sin cambiar el cursor guardado.
  }
}

$('menu-btn').addEventListener('click',e=>{e.stopPropagation();openMenu();});document.addEventListener('click',e=>{if(!$('menu').hidden&&!e.target.closest('#menu'))closeMenu();});
$('add-btn').addEventListener('click',addSheet);document.querySelectorAll('.tab-btn').forEach(b=>b.addEventListener('click',()=>{tab=b.dataset.tab;trackLabel(tab);render();if(tab==='chat')pullChat();}));
window.addEventListener('online',()=>{syncNow();flushChat();});document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncNow();pullChat();}});
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
iconLogo();applyDisplay(read(DISPLAY_KEY,{theme:'auto'}));
// La app se prepara debajo de la pantalla de inicio (login, elegir quién eres o los planes) y la
// pantalla de inicio se va sola, como en el resto de apps.
if(account){if(meId&&data.members.some(m=>m.id===meId)){showApp();render();}else{showApp();chooseMember();}syncNow();}else showLogin();
setTimeout(enterApp, SPLASH_HOLD_MS);
updateUnread();
let lastChatPoll=0;setInterval(()=>{if(!document.hidden)syncNow();},20000);setInterval(()=>{if(!document.hidden&&(tab==='chat'||Date.now()-lastChatPoll>=15000)){lastChatPoll=Date.now();pullChat();}},4000);
