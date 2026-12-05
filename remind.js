// Recordatorios de los planes. Lo usan la app (para decirle al servidor a qué horas avisar) y el
// service worker (para saber qué plan toca cuando llega el aviso). El servidor no conoce los planes:
// solo recibe horas sueltas.
//
//   «La víspera»: el día anterior a las 20:00.
//   «El mismo día»: 2 horas antes de la hora del plan, o a las 10:00 si no tiene hora.
// No se avisa de los planes borrados, de las propuestas ni de los planes a los que has dicho «No voy».
(function (root) {
  'use strict';

  function at(dateISO, hh, mm) {
    const d = new Date(`${dateISO}T00:00:00`);
    d.setHours(hh, mm, 0, 0);
    return d.getTime();
  }
  function addDays(dateISO, n) {
    const d = new Date(`${dateISO}T12:00:00`);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const fmtDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  // state: { groups: [{ group, name, plans: [{ id, title, emoji, date, time, place, status, deleted, mine }] }],
  //          remind: { eve: bool, day: bool } }
  function reminderSlots(state, now = Date.now()) {
    const out = [];
    const prefs = state.remind || { eve: true, day: true };
    for (const g of state.groups || []) {
      for (const p of g.plans || []) {
        if (p.deleted || p.status !== 'plan' || !p.date || p.mine === 'no') continue;
        const where = p.place ? ` · ${p.place}` : '';
        const when = p.time ? ` a las ${p.time}` : '';
        if (prefs.eve !== false) {
          const t = at(addDays(p.date, -1), 20, 0);
          if (t > now - 30 * 60e3) {
            out.push({ at: t, key: `${g.group.slice(0, 12)}:${p.id}:eve`, g: g.group, plan: p.id,
              title: `Mañana: ${p.emoji || '✨'} ${p.title}`, body: `${g.name} · ${fmtDay(p.date)}${when}${where}` });
          }
        }
        if (prefs.day !== false) {
          let t;
          if (p.time && /^\d{2}:\d{2}$/.test(p.time)) {
            const [h, m] = p.time.split(':').map(Number);
            t = at(p.date, h, m) - 2 * 3600e3;
          } else {
            t = at(p.date, 10, 0);
          }
          if (t > now - 30 * 60e3) {
            out.push({ at: t, key: `${g.group.slice(0, 12)}:${p.id}:day`, g: g.group, plan: p.id,
              title: p.time ? `En 2 horas: ${p.emoji || '✨'} ${p.title}` : `Hoy: ${p.emoji || '✨'} ${p.title}`,
              body: `${g.name}${when}${where}` });
          }
        }
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  root.BingRemind = { reminderSlots };
})(typeof self !== 'undefined' ? self : window);
