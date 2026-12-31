/* Home 12.5: open canvas. Authoring and native save contracts remain unchanged. */
window.StrataHome125 = (() => {
  const $ = id => document.getElementById(id), ui = () => StrataV8.ui;
  const tr = text => StrataI18n.t(text);
  const locale = () => StrataI18n.language === 'en' ? 'en-US' : 'es-AR';
  const number = n => Math.max(0, Math.floor(Number(n) || 0)).toLocaleString(locale());
  const cfg = () => state.config.dashboard ||= {};
  const rawText = (tag, cls, value) => { const n = ui().el(tag, cls, value); n.dataset.userText = ''; return n; };
  let ready = false, draft = '', destination = 'loose', historyOpen = false, capturing = false, pending = null;
  let drawer = null, drawerTab = 'medals';
  const entries = {
    'Amigos': 'Friends', 'Tu círculo de escritura': 'Your writing circle', 'Aún no hay amigos. Comparte tu código para empezar.': 'No friends yet. Share your code to get started.',
    'En este equipo': 'On this device', 'En línea': 'Online', 'Tu código de invitación': 'Your invitation code', 'Copiar código': 'Copy code', 'Código copiado': 'Code copied', 'No se pudo copiar el código.': 'Could not copy the code.',
    'Conectar cuenta': 'Connect account', 'Código de amigo': 'Friend code', 'Nombre del contacto': 'Contact name', 'Agregar contacto': 'Add contact', 'Enviar solicitud': 'Send request', 'Actualizar': 'Refresh', 'Aceptar': 'Accept', 'Solicitud de amistad': 'Friend request', 'Sincronizando…': 'Syncing…',
    'Iniciar dúo': 'Start duo', 'Confirmar dúo': 'Confirm duo', 'Finalizar dúo': 'End duo', 'Enviar toque': 'Send nudge', 'Eliminar contacto': 'Remove contact', 'Activo hoy': 'Active today', 'Llama pendiente': 'Waiting for the flame', 'días juntos': 'days together',
    'Seguimiento de esta semana': 'This week’s tracking', 'Agregar amigos': 'Add friends', 'Competidor': 'Competitor', 'Meta del duelo · XP': 'Duel target · XP', 'Iniciar seguimiento del duelo': 'Track duel',
    'Solo tú decides el próximo paso.': 'Your next step is yours to choose.', 'Liga de amigos': 'Friends league', 'Palabras': 'Words', 'Tiempo activo': 'Active time', 'Sprints': 'Sprints',
    'Buenos días': 'Good morning', 'Buenas tardes': 'Good afternoon', 'Buenas noches': 'Good evening',
    'Continúa tu obra': 'Continue your story', 'Tu próximo capítulo empieza aquí.': 'Your next chapter starts here.',
    'Nuevo': 'New', 'Abrir': 'Open', 'Continuar': 'Continue', 'Editado': 'Edited',
    'Ahora': 'Just now', 'Objetivo del manuscrito': 'Manuscript target', 'Definir objetivo': 'Set a target',
    'Sin objetivo definido': 'No target set', 'Palabras de destino (0 para quitar)': 'Target words (0 to remove)',
    'proyectos': 'projects', 'palabras totales': 'total words', 'capítulos': 'chapters', 'fichas y fuentes': 'entries & sources',
    'Racha libre': 'Your writing streak', 'Racha y rango': 'Streak & rank', 'Rango semanal': 'Weekly rank',
    'Tu ritmo, tu recompensa': 'Your rhythm, your reward', 'Tu pulso semanal': 'Your weekly pulse',
    'Completa tu meta y enciende la llama.': 'Reach your goal and light the flame.',
    'Siguiente rango': 'Next rank', 'Rango máximo': 'Highest rank', 'Progreso de rango': 'Rank progress',
    'Bronce': 'Bronze', 'Plata': 'Silver', 'Oro': 'Gold', 'Diamante': 'Diamond', 'Erudito': 'Scholar',
    'Meta Superada': 'Goal Surpassed', 'Bonificación personal': 'Personal bonus',
    'Ver Mapa de Actividad Mensual': 'View Monthly Activity Map', 'Configurar meta': 'Configure goal',
    'Mapa de actividad': 'Activity map', 'Últimos 30 días': 'Last 30 days',
    'Palabras escritas': 'Words written', 'Tiempo activo registrado': 'Recorded active time',
    'Sprints completados': 'Completed sprints', 'Proyectos de ese día': 'Projects that day',
    'Sin actividad registrada.': 'No activity recorded.', 'Sin registro de proyectos en esa fecha.': 'No project history for this date.',
    'El tiempo registrado corresponde a actividad en el editor.': 'Recorded time reflects activity in the editor.',
    'Menos': 'Less', 'Más': 'More', 'Día protegido': 'Protected day', 'Día completado': 'Goal completed',
    'Capturador de ideas': 'Quick capture', 'Una idea, antes de que se escape…': 'Catch an idea before it slips away…',
    'Destino de la idea': 'Idea destination', 'Nota suelta': 'Loose note', 'Wiki del proyecto activo': 'Active project Wiki',
    'Tarjeta en el Lienzo Libre': 'Free Canvas card', 'Capturar': 'Capture', 'Historial de ideas': 'Idea history',
    'Todavía no capturaste ideas.': 'No ideas captured yet.', 'Capturada': 'Captured',
    'No se pudo guardar. Tu idea sigue disponible; reintenta.': 'Could not save. Your idea is preserved; retry.',
    'Idea en proyecto protegido': 'Idea in a protected project', 'Proyecto protegido': 'Protected project',
    'Por guardar': 'Pending save', 'Escribe una idea de hasta 4000 caracteres.': 'Write an idea of up to 4000 characters.',
    'Duelos y rachas': 'Duels & shared streaks', 'Clasificación': 'Leaderboard', 'Medallas': 'Medals', 'Tienda': 'Streak shop',
    'Escribir acompañado también cuenta.': 'Writing together counts too.',
    'Comparte una racha de dúo con consentimiento de tu amigo o sigue un duelo semanal.': 'Share a duo streak with your friend’s consent or track a weekly duel.',
    'Abrir duelos': 'Open duels', 'Amigos y rachas compartidas': 'Friends & shared streaks',
    'Sincronizar clasificación': 'Sync leaderboard', 'Conectar amigos': 'Connect friends',
    'Clasificación verificada de Supabase. Los bonos locales no se envían.': 'Verified Supabase leaderboard. Local bonuses are not uploaded.',
    'Simulación local. Conecta Supabase en Amigos para ver cuentas reales.': 'Local simulation. Connect Supabase in Friends to see real accounts.',
    'Tu colección crece contigo.': 'Your collection grows with you.', 'Ver retos y récords': 'View challenges & records',
    'Saldo de canje': 'Redeemable XP', 'Los canjes no reducen tu rango. Los bonos y efectos son personales.': 'Redeeming does not lower your rank. Bonuses and effects are personal.',
    'Protector de hielo': 'Ice shield', 'Fuego azul': 'Blue fire', 'Fuego violeta': 'Violet fire',
    'Fuego clásico': 'Classic fire', 'Canjear': 'Redeem', 'Equipar': 'Equip', 'Equipado': 'Equipped',
    'Sin XP suficientes': 'Not enough XP', 'Máximo de 2 protectores': 'Maximum of 2 shields',
    'Canje completado': 'Reward redeemed', 'Protege un día sin actividad. Hasta dos en reserva.': 'Protect a missed day. Keep up to two in reserve.',
    'Un nuevo color para tu llama.': 'A new color for your flame.',
    'Alcanza el próximo rango a tu ritmo.': 'Reach the next rank at your own pace.',
    'No pudimos cargar la clasificación.': 'Could not load the leaderboard.',
    'Progreso hacia tu objetivo de palabras': 'Progress toward your word target',
    'Reserva de protectores': 'Shield reserve', 'Abrir racha y recompensas': 'Open streak & rewards',
    'minutos': 'minutes', 'Sin fecha registrada': 'No date recorded', 'Nota anterior': 'Previous note',
    'Hasta cinco metas extra por día otorgan un bono personal.': 'Up to five extra goals per day earn a personal bonus.',
    'Opciones del proyecto (Renombrar, Duplicar, Fijar, Eliminar)': 'Project options (Rename, Duplicate, Pin, Delete)',
    'Saldo total acumulado, menos los canjes previos.': 'Total accumulated XP minus previous redemptions.',
  };

  const flameSVG = '<svg viewBox="0 0 80 96" aria-hidden="true"><path class="flame-outer" d="M42 3C52 29 25 29 31 48C20 45 18 36 19 29C-13 68 10 93 40 93C74 93 93 57 63 33C66 50 56 55 54 49C48 39 58 24 42 3Z"/><path class="flame-inner" d="M43 48C49 61 38 66 42 74C32 72 30 65 30 61C17 80 28 90 41 90C56 90 63 72 54 65C54 74 47 71 49 64Z"/></svg>';
  const shieldSVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6Z"/><path d="m8 12 3 3 5-6"/></svg>';
  const rankSVG = '<svg viewBox="0 0 60 66" aria-hidden="true"><path class="rank125-shield" d="m30 3 24 12v25L30 62 6 40V15Z"/><path class="rank125-inside" d="m30 13 14 8v15L30 49 16 36V21Z"/><path class="rank125-star" d="m30 22 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1Z"/></svg>';

  function ratio(day, c = cfg()) {
    const type = day.goal_type || c.goal_type || 'words';
    const target = Math.max(1, Number(day.goal_target || (type === 'minutes' ? c.goal_minutes || 30 : c.goal || 500)));
    const value = type === 'minutes' ? (day.seconds || 0) / 60 : day.words || 0;
    return { value, target, type, percent: Math.round(value / target * 100), multiple: Math.floor(value / target) };
  }
  function awardOverdrive(day, c = cfg()) {
    const r = ratio(day, c), tier = StrataGoals.tiers.find(t => t.id === day.level) || StrataGoals.tiers[1];
    const bonus = Math.min(5, Math.max(0, r.multiple - 1)) * Math.floor(tier.xp * .2);
    day.overdrive_xp = Math.max(day.overdrive_xp || 0, bonus);
    return day.overdrive_xp;
  }
  function wallet() {
    const d = cfg(), earned = Object.values(d.activity || {}).reduce((n, day) => n + (day.xp || 0) + (day.sprint_xp || 0) + (day.overdrive_xp || 0), 0);
    const spent = (d.streak_shop?.ledger || []).reduce((n, item) => n + item.cost, 0);
    return Math.max(0, earned - spent);
  }
  const rewards = [{ id: 'ice', label: 'Protector de hielo', cost: 250 }, { id: 'blue', label: 'Fuego azul', cost: 400 }, { id: 'violet', label: 'Fuego violeta', cost: 600 }];
  function buy(id) {
    const item = rewards.find(r => r.id === id), d = cfg();
    if (!item) return false;
    d.streak_shop ||= { ledger: [], owned: [], equipped: 'classic' };
    const shop = d.streak_shop; shop.owned ||= []; shop.ledger ||= [];
    if (id !== 'ice' && shop.owned.includes(id)) { shop.equipped = id; scheduleConfigSave(); refresh(); return true; }
    if (wallet() < item.cost || (id === 'ice' && (d.gamification?.freezes || 0) >= 2)) return false;
    if (id === 'ice') { d.gamification ||= { freezes: 0, earned: [] }; d.gamification.freezes++; }
    else { shop.owned.push(id); shop.equipped = id; }
    shop.ledger.push({ id: uid('reward'), item: id, cost: item.cost, time: new Date().toISOString() });
    scheduleConfigSave(); refresh(); showToast(tr('Canje completado')); return true;
  }
  function fireColor() { return cfg().streak_shop?.equipped || 'classic'; }
  function themeDialog(modal) {
    const home = getComputedStyle($('home-screen'));
    for (const key of ['--bg-panel-solid', '--bg-elev', '--text', '--text-muted', '--accent', '--accent-text', '--accent-soft', '--line', '--hover']) modal.style.setProperty(key, home.getPropertyValue(key));
    modal.style.setProperty('--bg-panel', home.getPropertyValue('--bg-panel-solid'));
    modal.style.colorScheme = $('home-screen').style.colorScheme;
  }
  function previous(date, amount) { const d = new Date(date); d.setDate(d.getDate() - amount); return d; }
  function timestamp(value) {
    if (!value) return tr('Sin fecha registrada');
    const date = new Date(value), minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (!Number.isFinite(minutes)) return tr('Sin fecha registrada');
    if (minutes < 1) return tr('Ahora');
    const en = StrataI18n.language === 'en';
    if (minutes < 60) return en ? `${minutes} min ago` : `hace ${minutes} min`;
    if (minutes < 1440) return en ? `${Math.floor(minutes / 60)} h ago` : `hace ${Math.floor(minutes / 60)} h`;
    return new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short' }).format(date);
  }
  function projectWords() {
    const active = getActiveSheet(), live = [...document.querySelectorAll('#pages-stack .page-editor')];
    return state.project.document.sheets.reduce((sum, sheet) => sum + (sheet.id === active.id && live.length ? live.map(n => n.innerHTML) : sheet.pages).reduce((n, raw) => {
      const node = document.createElement('div'); node.innerHTML = StrataEditorial.cleanExportHtml(raw, sheet);
      return n + (node.textContent.trim().match(/\S+/g) || []).length;
    }, 0), 0);
  }
  function setTarget() {
    const { dialog, field, button } = ui();
    dialog(tr('Objetivo del manuscrito'), (body, modal) => {
      themeDialog(modal);
      const target = field(tr('Palabras de destino (0 para quitar)'), state.project.document.target_words || 0, 'number');
      target.input.min = 0; target.input.max = 10000000; target.input.step = 100;
      body.append(target.wrap, button(tr('Guardar'), () => {
        const value = Number(target.input.value); if (!Number.isInteger(value) || value < 0 || value > 10000000) return;
        state.project.document.target_words = value; scheduleProjectSave(); header(); modal.close();
      }, 'btn primary'));
    });
  }
  function header() {
    if (!ready) return;
    const { el, button } = ui(), hero = document.querySelector('.home-hero');
    const embedded = Boolean(window.strataDesktop?.embeddedInAegis);
    const name = embedded ? '' : $('account-button')?.dataset.accountName, hour = new Date().getHours();
    let greeting = $('home-greeting125');
    if (!greeting) { greeting = el('h2'); greeting.id = 'home-greeting125'; document.querySelector('.home-title-row').after(greeting); }
    greeting.replaceChildren(document.createTextNode(tr(name && name !== 'Invitado' ? hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches' : 'Continúa tu obra')));
    if (name && name !== 'Invitado') greeting.append(document.createTextNode(', '), rawText('span', '', name.trim().split(/\s+/)[0]));
    const badge = document.querySelector('.home-version-badge');
    if (badge) badge.textContent = embedded ? 'AEGIS Studio' : 'Estudio';
    document.querySelector('.home-subtitle').textContent = tr('Tu próximo capítulo empieza aquí.');
    $('btn-home-new-blank').querySelector('span').textContent = '+ ' + tr('Nuevo');
    $('btn-home-open-pc').querySelector('span').textContent = tr('Abrir');
    const resume = $('btn-home-resume'), title = state.project.document.title || 'Manuscrito';
    $('home-resume-label').replaceChildren(document.createTextNode('▶ ' + tr('Continuar') + ' «'), rawText('span', '', title), document.createTextNode('»'));
    resume.title = tr('Continuar') + ' «' + title + '»';
    let meta = $('home-resume-meta125'); if (!meta) { meta = el('small'); meta.id = 'home-resume-meta125'; resume.append(meta); }
    const recent = (state.ui.recentProjects || []).find(p => p.file_path === state.meta.filePath);
    const words = projectWords();
    meta.textContent = `${tr('Editado')} ${timestamp(state.project.document.updated_at || recent?.updated_at)} · ${number(words)} ${tr('palabras')}`;
    let goal = $('home-target125'); if (!goal) { goal = button('', setTarget, 'home-target125'); goal.id = 'home-target125'; document.querySelector('.home-hero-actions').append(goal); }
    const target = state.project.document.target_words || 0;
    goal.replaceChildren(el('span', '', target ? `${number(words)} / ${number(target)} ${tr('palabras')}` : tr('Definir objetivo')));
    goal.setAttribute('aria-label', tr('Objetivo del manuscrito')); goal.style.setProperty('--target-progress', (target ? Math.min(100, words / target * 100) : 0) + '%');
    const line = el('i'); line.setAttribute('aria-hidden', 'true'); goal.append(line);
    goal.hidden = true;
    for (const [node, label, icon] of [[$('btn-home-new-blank'), 'Nuevo', 'filePlus'], [$('btn-home-open-pc'), 'Abrir', 'folderOpen'], [$('home-relax'), 'Modo relax', 'moon'], [document.querySelector('.home-hero-actions>.text-btn'), 'Personalizar Inicio', 'settings']]) {
      if (!node) continue;
      node.classList.add('home128-icon'); node.title = tr(label); node.setAttribute('aria-label', tr(label));
      let art = node.querySelector('.ic'); if (!art) { art = el('span', 'ic'); node.prepend(art); }
      art.innerHTML = ICONS[icon] || ICONS.settings; art.setAttribute('aria-hidden', 'true');
    }
    const recentProjects = state.ui.recentProjects || [], stats = $('home-global-stats'); stats.replaceChildren();
    for (const [icon, value, label] of [['folderOpen', recentProjects.length, 'proyectos'], ['fileText', recentProjects.reduce((n, p) => n + (p.words || 0), 0), 'palabras totales'], ['layers', recentProjects.reduce((n, p) => n + (p.sheets_count || 0), 0), 'capítulos'], ['book', recentProjects.reduce((n, p) => n + (p.fichas_count || 0), 0), 'fichas y fuentes']]) {
      const item = el('span', 'home-stat-open'); item.innerHTML = ICONS[icon]; item.append(el('b', '', number(value)), document.createTextNode(' ' + tr(label))); stats.append(item);
    }
    hero.classList.add('open-hero125');
    let ambient = $('home-ambient125');
    if (!ambient) { ambient = el('div'); ambient.id = 'home-ambient125'; ambient.setAttribute('aria-hidden', 'true'); $('home-screen').prepend(ambient); }
    ambient.style.backgroundImage = /^data:image\/(png|jpeg|webp|gif);base64,/i.test(cfg().banner || '') ? `url("${cfg().banner}")` : 'none';
  }

  function streak(host) {
    const { el, button } = ui(), d = cfg(), day = d.activity?.[StrataGoals.dateKey()] || {}, rank = StrataGoals.rank();
    const box = el('section', 'streak125'); box.setAttribute('aria-label', tr('Racha libre')); box.dataset.fire = fireColor();
    const flame = button('', () => openDrawer('medals'), 'flame125'); flame.innerHTML = flameSVG;
    flame.setAttribute('aria-label', tr('Abrir racha y recompensas')); flame.classList.toggle('is-cold', !StrataGoals.completed(day)); flame.classList.toggle('is-overdrive', ratio(day).multiple >= 2);
    const info = el('div', 'streak125-info'), count = StrataGoals.streak();
    info.append(el('small', 'home125-eyebrow', tr('Racha libre')), el('strong', 'streak125-count', `${count} ${StrataI18n.language === 'en' ? count === 1 ? 'day' : 'days' : count === 1 ? 'día' : 'días'}`));
    const league = button('', () => openDrawer('medals'), 'rank125'), emblem = el('span', 'rank125-emblem'); emblem.innerHTML = rankSVG;
    emblem.dataset.rank = rank.current[0]; league.append(emblem, el('span', '', tr(rank.current[0])), el('small', '', `${number(rank.xp)} XP`));
    league.setAttribute('aria-label', tr('Rango semanal') + ': ' + tr(rank.current[0]));
    const progress = el('div', 'rank125-progress'), start = rank.current[1], end = rank.next?.[1];
    progress.style.setProperty('--rank-progress', (end ? Math.min(100, (rank.xp - start) / (end - start) * 100) : 100) + '%');
    progress.role = 'progressbar'; progress.setAttribute('aria-valuenow', Math.round(end ? (rank.xp - start) / (end - start) * 100 : 100)); progress.setAttribute('aria-valuemin', 0); progress.setAttribute('aria-valuemax', 100); progress.setAttribute('aria-label', tr('Progreso de rango'));
    progress.append(el('i')); info.append(league, progress, el('small', 'rank125-next', end ? `${tr('Siguiente rango')}: ${tr(rank.next[0])} · ${number(end - rank.xp)} XP` : tr('Rango máximo')));
    const shields = button('', () => openDrawer('shop'), 'shields125'), balance = d.gamification?.freezes || 0;
    shields.setAttribute('aria-label', `${tr('Reserva de protectores')}: ${balance} / 2`);
    for (let i = 0; i < 2; i++) { const shield = el('span', i < balance ? 'filled' : 'empty'); shield.innerHTML = shieldSVG; shields.append(shield); }
    shields.append(el('small', '', `${balance} / 2`)); info.append(shields); box.append(flame, info); host.append(box);
  }
  function pulse(host) {
    const { el, button } = ui(), d = cfg(), today = d.activity?.[StrataGoals.dateKey()] || {}, r = ratio(today), box = el('section', 'pulse125');
    box.classList.toggle('overdrive125', r.multiple >= 2);
    const top = el('div', 'pulse125-head'); top.append(el('small', 'home125-eyebrow', tr('Tu pulso semanal')), button(tr('Configurar meta'), () => StrataGoals.configure(), 'home125-link')); box.append(top);
    box.append(el('strong', 'pulse125-count', `${number(r.value)} / ${number(r.target)} ${tr(r.type === 'minutes' ? 'minutos' : 'palabras')}`));
    box.append(el('span', 'pulse125-percent', r.multiple >= 2 ? `⚡ ${number(r.percent)}% — ${StrataI18n.language === 'es' ? '¡' : ''}${tr('Meta Superada')} (×${r.multiple})!` : `${r.percent}%`));
    const week = el('div', 'pulse125-week'); week.setAttribute('aria-label', tr('Tu pulso semanal'));
    StrataGoals.weekly().forEach(({ date, day }) => {
      const key = StrataGoals.dateKey(date), value = ratio(day), tile = button('', () => activity(key), 'pulse125-day');
      tile.dataset.day = key; tile.classList.toggle('today', key === StrataGoals.dateKey()); tile.classList.toggle('achieved', StrataGoals.completed(day));
      tile.style.setProperty('--day-progress', Math.min(100, value.percent) + '%');
      tile.setAttribute('aria-label', `${new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(date)}: ${number(day.words || 0)} ${tr('palabras')}`);
      const circle = el('span', 'pulse125-ring', StrataGoals.completed(day) ? '✓' : day.frozen ? '❄' : date.getDate());
      tile.append(el('small', '', new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(date) + ' ' + date.getDate()), circle); week.append(tile);
    });
    box.append(week, button(tr('Ver Mapa de Actividad Mensual') + ' ↗', () => activity(), 'home125-link'));
    if (today.overdrive_xp) { const bonus = el('small', 'pulse125-bonus', `+${number(today.overdrive_xp)} XP · ${tr('Bonificación personal')}`); bonus.title = tr('Hasta cinco metas extra por día otorgan un bono personal.'); box.append(bonus); }
    host.append(box);
  }

  function ideaText(entry) {
    if (!entry.protected) return entry.text || '';
    if (entry.project_id === state.meta.filePath) {
      if (entry.destination === 'wiki') return state.project.fichas.find(f => f.id === entry.entity_id)?.description || tr('Idea en proyecto protegido');
      return state.project.canvases?.find(b => b.id === entry.board_id)?.items.find(n => n.id === entry.entity_id)?.text || tr('Idea en proyecto protegido');
    }
    return tr('Idea en proyecto protegido');
  }
  async function capture(text = draft, target = destination) {
    text = text.trim(); if (capturing) return false;
    if (!text || text.length > 4000 || !['loose', 'wiki', 'canvas'].includes(target)) { showToast(tr('Escribe una idea de hasta 4000 caracteres.')); return false; }
    capturing = true; const project = state.project, d = cfg(); d.ideas ||= [];
    try {
      let entry;
      if (pending?.project === project && pending.text === text && pending.target === target) entry = pending.entry;
      else {
        entry = { id: uid('capture'), time: new Date().toISOString(), destination: target, saved: false, project_id: target === 'loose' ? null : state.meta.filePath };
        entry.protected = target !== 'loose' && !!project._protected;
        entry.project_title = entry.protected ? '' : target === 'loose' ? '' : project.document.title;
        if (!entry.protected) entry.text = text;
        if (target === 'wiki') {
          entry.entity_id = uid('ficha');
          project.fichas.push({ id: entry.entity_id, name: text.split('\n')[0].slice(0, 80), description: text, category: 'Ideas', color: '#8baea3', image: '', properties: [], relations: [], notes: '', extracts: [] });
          scheduleProjectSave(); renderWikiPanel();
        } else if (target === 'canvas') { const result = StrataCanvas.capture(text); entry.entity_id = result.item_id; entry.board_id = result.board_id; }
        d.ideas.unshift(entry); d.ideas = d.ideas.slice(0, 100); pending = { project, text, target, entry };
      }
      if (target !== 'loose' && !await commitProjectSave(false)) throw Error('save');
      entry.saved = true;
      const saved = await apiPost('/api/config', state.config); if (!saved.ok) { entry.saved = false; throw Error('config'); }
      pending = null; draft = ''; if ($('capture125-input')) $('capture125-input').value = '';
      showToast(tr('Capturada')); captureHistory(); return true;
    } catch (error) {
      showToast(tr('No se pudo guardar. Tu idea sigue disponible; reintenta.')); captureHistory(); return false;
    } finally { capturing = false; $('capture125-submit')?.removeAttribute('disabled'); }
  }
  function captureHistory() {
    const host = $('capture125-history'); if (!host) return;
    host.replaceChildren();
    for (const entry of cfg().ideas || []) {
      const row = ui().el('article', 'capture125-entry');
      row.append(rawText('p', '', ideaText(entry)), ui().el('small', '', `${tr(entry.destination === 'wiki' ? 'Wiki del proyecto activo' : entry.destination === 'canvas' ? 'Tarjeta en el Lienzo Libre' : 'Nota suelta')} · ${entry.migrated ? tr('Nota anterior') : timestamp(entry.time)}${entry.saved === false ? ' · ' + tr('Por guardar') : ''}`)); host.append(row);
    }
    if (!host.children.length) host.append(ui().el('p', 'home125-muted', tr('Todavía no capturaste ideas.')));
  }
  function quickCapture() {
    const topGrid = $('strata-bento-top-grid');
    let host = $('capture125');
    if (!host) {
      host = ui().el('section', 'capture125');
      host.id = 'capture125';
    }
    if (topGrid && host.previousElementSibling !== topGrid) {
      topGrid.after(host);
    } else if (!topGrid && !host.parentElement) {
      $('beta-dashboard')?.after(host);
    }
    const focused = document.activeElement?.id === 'capture125-input', caret = focused ? document.activeElement.selectionStart : 0;
    host.replaceChildren(); host.hidden = cfg().widgets?.notes === false;
    const { el, button } = ui(), form = el('form', 'capture125-form'), input = el('input'), target = el('select');
    input.id = 'capture125-input'; input.value = draft; input.placeholder = tr('Una idea, antes de que se escape…'); input.maxLength = 4000; input.setAttribute('aria-label', tr('Capturador de ideas')); input.oninput = () => draft = input.value;
    target.setAttribute('aria-label', tr('Destino de la idea'));
    for (const [value, label] of [['loose', 'Nota suelta'], ['wiki', 'Wiki del proyecto activo'], ['canvas', 'Tarjeta en el Lienzo Libre']]) { const option = el('option', '', tr(label)); option.value = value; target.append(option); }
    target.value = destination; target.onchange = () => destination = target.value;
    const submit = button(tr('Capturar') + ' ↵', () => {}, 'capture125-submit'); submit.id = 'capture125-submit'; submit.type = 'submit'; submit.disabled = capturing;
    form.onsubmit = e => { e.preventDefault(); submit.disabled = true; capture(input.value, target.value).finally(() => submit.disabled = false); };
    form.append(input, target, submit);
    host.append(form); if (focused) { input.focus({ preventScroll: true }); input.setSelectionRange(caret, caret); }
  }
  function renderDashboard() {
    if (!ready) return;
    const topGrid = $('strata-bento-top-grid');
    let host = $('beta-dashboard');
    if (!host) {
      host = ui().el('div');
      host.id = 'beta-dashboard';
    }
    if (topGrid && host.parentElement !== topGrid) {
      topGrid.append(host);
    } else if (!topGrid && !host.parentElement) {
      document.querySelector('.home-hero')?.after(host);
    }
    host.className = 'beta-dashboard open-dashboard125 strata-bento-metrics-pair'; host.replaceChildren();
    if (cfg().widgets?.streak !== false) streak(host);
    if (cfg().widgets?.goals !== false) pulse(host);
    host.dataset.widgets = String(host.children.length);
    $('home-pane-recent').classList.toggle('widget-hidden', cfg().widgets?.recent === false);
    quickCapture(); header();
  }

  function activity(selected = StrataGoals.dateKey()) {
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    const { dialog, el, button } = ui();
    dialog(tr('Mapa de actividad'), (body, modal) => {
      themeDialog(modal);
      modal.classList.add('activity125-dialog'); const heat = el('div', 'heat125'), detail = el('section', 'activity125-detail');
      function choose(key) {
        const date = new Date(key + 'T12:00:00'), day = cfg().activity?.[key] || {}, sprints = (cfg().sprints || []).filter(s => StrataGoals.dateKey(new Date(s.time)) === key);
        detail.replaceChildren(el('h3', '', new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long' }).format(date)));
        const stats = el('div', 'activity125-stats');
        for (const [icon, label, value] of [['pen', 'Palabras', number(day.words || 0)], ['clock', 'Tiempo activo', `${Math.floor((day.seconds || 0) / 60)} min ${Math.floor((day.seconds || 0) % 60)} s`], ['zap', 'Sprints', number(sprints.length)]]) {
          const stat = el('div', 'activity128-stat'), art = el('span', 'ic'); art.innerHTML = ICONS[icon] || ICONS.fileText; art.setAttribute('aria-hidden', 'true'); stat.append(art, el('strong', '', value), el('small', '', tr(label))); stats.append(stat);
        }
        detail.append(stats, el('h4', '', tr('Proyectos de ese día')));
        for (const project of day.projects || []) { const row = el('div', 'activity125-project'); row.append(rawText('strong', '', project.title), el('span', '', `${number(project.words)} ${tr('palabras')} · ${Math.floor(project.seconds / 60)} min`)); detail.append(row); }
        if (!day.projects?.length) detail.append(el('p', 'home125-muted', tr('Sin registro de proyectos en esa fecha.')));
        detail.append(el('small', 'home125-muted', tr('El tiempo registrado corresponde a actividad en el editor.')));
        heat.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.day === key)));
      }
      const first = previous(new Date(), 29), weekdays = el('div', 'heat128-weekdays');
      for (let i = 0; i < 7; i++) { const date = new Date(2026, 0, 5 + i); weekdays.append(el('span', '', new Intl.DateTimeFormat(locale(), { weekday: 'short' }).format(date))); }
      for (let i = 0; i < (first.getDay() + 6) % 7; i++) { const gap = el('span'); gap.setAttribute('aria-hidden', 'true'); heat.append(gap); }
      const maxWords = Math.max(1, ...Array.from({length:30}, (_,i) => cfg().activity?.[StrataGoals.dateKey(previous(new Date(), i))]?.words || 0));
      for (let i = 29; i >= 0; i--) {
        const date = previous(new Date(), i), key = StrataGoals.dateKey(date), day = cfg().activity?.[key] || {};
        const b = button(String(date.getDate()), () => choose(key), 'heat125-day'); b.dataset.day = key;
        b.style.setProperty('--heat', day.words || day.seconds ? String(Math.max(.15, Math.min(1, (day.words || 0) / maxWords))) : '0'); b.title = `${key} · ${number(day.words)} ${tr('palabras')}`;
        b.setAttribute('aria-label', b.title); heat.append(b);
      }
      body.append(el('p', 'home125-eyebrow', tr('Últimos 30 días')), weekdays, heat, detail); choose(selected);
    });
  }
  function medals(host) {
    const { el, button } = ui(), flags = Strata12.recordProgress();
    host.append(el('p', 'home125-muted', tr('Tu colección crece contigo.')));
    const list = el('div', 'medals125');
    for (const [id, symbol, name] of [['early', '☀', '☀ Madrugador'], ['marathon', '✦', '✦ Maratón 2k'], ['streak', '🔥', '🔥 7 Días Imparable'], ['apa', '✎', '📚 Investigador APA']]) {
      const item = el('article', 'medal125'); item.classList.toggle('locked', !flags[id]);
      item.append(el('span', 'medal125-symbol', symbol), el('strong', '', tr(name)), el('small', '', tr(flags[id] ? 'Desbloqueada' : 'Pendiente'))); list.append(item);
    }
    host.append(list, el('p', 'home125-muted', `${number(StrataGoals.rank().words)} ${tr('palabras')} · ${number(StrataGoals.rank().xp)} XP`));
  }
  function shop(host) {
    const { el, button } = ui(), d = cfg(), owned = d.streak_shop?.owned || [];
    host.append(el('strong', 'shop125-balance', `${number(wallet())} XP`), el('p', 'home125-muted', tr('Saldo de canje')), el('small', 'home125-muted', tr('Saldo total acumulado, menos los canjes previos.')), el('p', 'home125-muted', tr('Los canjes no reducen tu rango. Los bonos y efectos son personales.')));
    const classic = button(tr('Fuego clásico') + (fireColor() === 'classic' ? ' · ' + tr('Equipado') : ''), () => { d.streak_shop ||= { ledger: [], owned: [] }; d.streak_shop.equipped = 'classic'; scheduleConfigSave(); refresh(); }, 'home125-link'); host.append(classic);
    for (const reward of rewards) {
      const row = el('article', 'shop125-row'), art = el('div', 'shop125-art'); art.dataset.fire = reward.id; art.innerHTML = reward.id === 'ice' ? shieldSVG : flameSVG;
      const text = el('div'); text.append(el('h3', '', tr(reward.label)), el('small', 'home125-muted', tr(reward.id === 'ice' ? 'Protege un día sin actividad. Hasta dos en reserva.' : 'Un nuevo color para tu llama.')));
      const unlocked = owned.includes(reward.id), equipped = fireColor() === reward.id;
      const full = reward.id === 'ice' && (d.gamification?.freezes || 0) >= 2;
      const action = button(full ? tr('Máximo de 2 protectores') : equipped ? tr('Equipado') : unlocked ? tr('Equipar') : `${number(reward.cost)} XP · ${tr('Canjear')}`, () => buy(reward.id), 'btn');
      action.disabled = full || equipped || (!unlocked && wallet() < reward.cost);
      if (action.disabled) action.title = tr(equipped ? 'Equipado' : reward.id === 'ice' && (d.gamification?.freezes || 0) >= 2 ? 'Máximo de 2 protectores' : 'Sin XP suficientes');
      row.append(art, text, action); host.append(row);
    }
  }
  function leaderboard(host) {
    const { el, button } = ui(), status = el('p', 'home125-muted'), table = el('ol', 'leaderboard125'); let busy = false;
    const paint = snapshot => {
      const cloud = snapshot?.mode === 'cloud'; status.textContent = tr(cloud ? 'Liga de amigos' : 'En este equipo');
      table.replaceChildren(); const rows = [{ name: StrataI18n.language === 'en' ? 'You' : 'Tú', xp: cloud ? snapshot.my_xp || 0 : StrataGoals.rank().xp }, ...(snapshot?.friends || [])].sort((a, b) => (b.xp || 0) - (a.xp || 0));
      const podium = el('div', 'podium128');
      rows.slice(0,3).forEach((row,i) => { const step = el('div', 'podium128-step'); step.dataset.place = i + 1; step.append(el('span', 'podium128-medal', ['🥇','🥈','🥉'][i]), el('b', '', String(i+1)), rawText('strong', '', row.name), el('small', '', `${number(row.xp)} XP`)); podium.append(step); });
      rows.forEach((row, i) => { const item = el('li'); item.append(el('span', 'leaderboard125-position', String(i + 1).padStart(2, '0')), rawText('strong', '', row.name), el('span', '', `${number(row.xp)} XP`)); table.append(item); });
      host.querySelector('.podium128')?.remove(); status.after(podium);
    };
    const refresh = button(tr('Sincronizar clasificación'), async () => { if (busy) return; busy = true; refresh.disabled = true; try { const result = await StrataFriends.request('snapshot'); if (host.isConnected) paint(result); } catch { status.textContent = tr('No pudimos cargar la clasificación.'); } finally { busy = false; refresh.disabled = false; } });
    host.append(status, table, refresh, button(tr('Conectar amigos'), () => openDrawer('friends'), 'home125-link')); paint(StrataFriends.snapshot);
  }
  function drawerContent() {
    const host = drawer?.querySelector('.home125-drawer-content'); if (!host) return; host.replaceChildren();
    themeDialog(drawer);
    const { el, button } = ui();
    drawer.querySelectorAll('[data-home125-tab]').forEach(b => { b.setAttribute('aria-selected', String(b.dataset.home125Tab === drawerTab)); b.tabIndex = b.dataset.home125Tab === drawerTab ? 0 : -1; b.textContent = tr({ together: 'Duelos y rachas', league: 'Clasificación', friends: 'Amigos', medals: 'Medallas', shop: 'Tienda' }[b.dataset.home125Tab]); });
    host.setAttribute('aria-labelledby', 'home125-tab-' + drawerTab);
    if (drawerTab === 'together') Strata12.mountDuels(host);
    if (drawerTab === 'friends') StrataFriends.mount(host);
    if (drawerTab === 'league') leaderboard(host);
    if (drawerTab === 'medals') medals(host);
    if (drawerTab === 'shop') shop(host);
  }
  function openDrawer(tab = 'medals') {
    drawerTab = ['medals', 'shop'].includes(tab) ? tab : 'medals';
    if (drawer?.open) { drawerContent(); return; }
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    closeModals();
    const { dialog, el, button } = ui();
    drawer = dialog(tr('Racha y rango'), (body, modal) => {
      modal.classList.add('home125-drawer'); themeDialog(modal);
      const tabs = el('nav', 'home125-drawer-tabs'); tabs.role = 'tablist';
      for (const id of ['medals', 'shop']) { const b = button('', () => { drawerTab = id; drawerContent(); }); b.id = 'home125-tab-' + id; b.dataset.home125Tab = id; b.role = 'tab'; b.setAttribute('aria-controls', 'home125-drawer-content'); tabs.append(b); }
      tabs.addEventListener('keydown', e => { if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); const buttons = [...tabs.children], at = buttons.indexOf(document.activeElement); const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length; buttons[next].click(); buttons[next].focus(); });
      const content = el('section', 'home125-drawer-content'); content.id = 'home125-drawer-content'; content.role = 'tabpanel'; body.append(tabs, content);
      modal.addEventListener('close', () => { if (drawer === modal) drawer = null; });
      modal.addEventListener('pointerdown', e => { const r = modal.getBoundingClientRect(); if (e.target === modal && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) modal.close(); });
    }); drawerContent();
  }
  function covers() {
    for (const card of document.querySelectorAll('#home-recent-grid .recent-card')) {
      const path = card.dataset.projectPath, project = state.ui.recentProjects.find(p => p.file_path === path), image = card.querySelector(':scope > .home-cover,:scope > .home-default-cover');
      if (!project) continue;
      const count = project.is_current ? projectWords() : Number(project.words) || 0;
      const target = project.is_current ? state.project.document.target_words || 0 : Number(project.target_words) || 0;
      const wordsLabel = card.querySelector('.rc-words-num');
      if (wordsLabel) wordsLabel.replaceChildren(document.createTextNode(number(count)), ui().el('span', '', tr('palabras')));
      const time = card.querySelector('.rc-time'); if (time) time.textContent = timestamp(project.updated_at);
      const badges = card.querySelector('.rc-badges');
      if (badges) { badges.replaceChildren(); for (const [value, label] of [[project.sheets_count || 1, 'capítulos'], [project.fichas_count || 0, 'fichas y fuentes']]) badges.append(ui().el('span', '', number(value) + ' ' + tr(label))); }
      const more = card.querySelector('.rc-more-btn'); if (more) { more.title = tr('Opciones del proyecto (Renombrar, Duplicar, Fijar, Eliminar)'); more.setAttribute('aria-label', more.title); }
      const line = card.querySelector('.rc-progress');
      if (line) { line.querySelector('.rc-progress-bar').style.width = (target ? Math.min(100, count / target * 100) : 0) + '%'; line.title = target ? `${number(count)} / ${number(target)} ${tr('palabras')}` : tr('Sin objetivo definido'); }
      if (card.dataset.home125 || !image) continue; card.dataset.home125 = 'true';
      const cover = ui().el('div', 'book125-cover'), overlay = ui().el('div', 'book125-overlay'), heading = card.querySelector('.rc-head'), words = card.querySelector('.rc-words-num'), progress = card.querySelector('.rc-progress');
      image.before(cover); cover.append(image); overlay.append(heading); cover.append(overlay); card.prepend(cover);
      if (progress) cover.append(progress);
      const meta = ui().el('div', 'book125-meta'); if (words) meta.append(words); card.querySelector('.rc-body-split')?.before(meta); card.querySelector('.rc-body-split')?.remove();
      card.querySelector('.rc-file').hidden = true; heading.querySelector('.rc-title')?.setAttribute('data-user-text', '');
      card.tabIndex = 0; card.setAttribute('role', 'group'); card.setAttribute('aria-label', project.title);
      card.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); card.click(); } });
    }
  }
  function refresh() { renderDashboard(); if (drawer?.open) drawerContent(); }
  function init() {
    if (ready) return; ready = true; StrataI18n.register(entries); document.body.classList.add('home-edition125');
    const d = cfg();
    if (!d.capture125_migrated) { if (d.notes?.trim()) { d.ideas ||= []; d.ideas.unshift({ id: uid('capture'), destination: 'loose', text: d.notes, saved: true, migrated: true }); } d.capture125_migrated = true; scheduleConfigSave(); }
    const oldHome = renderHomeScreen; renderHomeScreen = function (...args) { const result = oldHome(...args); renderDashboard(); covers(); return result; };
    const oldChrome = renderTopChrome; renderTopChrome = function (...args) { const result = oldChrome(...args); if (state.ui.homeOpen) header(); return result; };
    StrataBeta2.dashboard = renderDashboard;
    document.addEventListener('strata:language', () => { refresh(); covers(); });
    let lastDay = StrataGoals.dateKey();
    const heartbeat = () => { if (!state.ui.homeOpen || document.hidden) return; const today = StrataGoals.dateKey(); if (today !== lastDay) { lastDay = today; refresh(); } else header(); };
    setInterval(heartbeat, 60000); document.addEventListener('visibilitychange', heartbeat);
    renderHomeScreen(); renderDashboard();
  }
  return { init, refresh, awardOverdrive, ratio, wallet, buy, capture, activity, openDrawer, header, covers, get ready() { return ready; } };
})();
