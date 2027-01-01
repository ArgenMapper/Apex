(() => {
  'use strict';

  // =========================================================================
  // AEGIS // TERMINAL + STRATA STUDIO — ADAPTER UNIFICADO & CREATIVO
  // =========================================================================

  const AEGIS_SHARED = (window.__aegisStrataShared = window.__aegisStrataShared || {});
  const CUSTOM_IGNORE_WORDS = (AEGIS_SHARED.ignoreWords = AEGIS_SHARED.ignoreWords || new Set());

  const STORAGE_KEYS = {
    uiMode: 'aegis_strata_ui_mode',
    customDict: 'aegis_strata_custom_dict',
    spellLive: 'aegis_strata_spell_live',
    theme: 'aegis_theme',
    animations: 'aegis_animations',
  };

  const VALID_THEMES = new Set([
    'theme-night',
    'theme-paper',
    'theme-obsidian',
    'theme-dusk',
    'theme-daylight',
    'theme-sepia',
    'theme-victorian',
    'theme-synthwave',
    'theme-linen',
    'theme-aurora',
    'theme-frosted',
    'theme-midnight-cyan',
    'theme-slate-hybrid',
    'theme-slate-hybrid-dark',
    'theme-arctic-frost',
    'theme-obsidian-gold',
    'theme-sand-mauve',
    'theme-mint-sage',
    'theme-noir-violet',
    'theme-forest-dark',
    'theme-toolnova',
    'theme-nexora',
    'theme-sao-aincrad',
  ]);

  const VALID_MODES = new Set(['atelier', 'bento', 'ribbon']);

  const UI_MODE_META = [
    {
      id: 'atelier',
      shortLabel: 'Atelier',
      title: 'Atelier Creativo · Isla Flotante',
      desc: 'Oculta la cinta clásica Word y coloca una isla de comando flotante + HUD vivo del manuscrito.',
      tabLabels: ['Atelier'],
    },
    {
      id: 'bento',
      shortLabel: 'Bento',
      title: 'Estudio Modular Bento',
      desc: 'Paneles encuadrados en bloques simétricos de igual jerarquía y respiración visual.',
      tabLabels: ['Bento'],
    },
    {
      id: 'ribbon',
      shortLabel: 'Cinta',
      title: 'Cinta Cápsula AEGIS',
      desc: 'Barra superior completa modernizada con cápsulas AEGIS y controles visibles todo el tiempo.',
      tabLabels: ['Cinta'],
    },
  ];

  // Diccionario curado ES/EN (>280 reglas sin ambigüedades frecuentes en verbos)
  const ES_WORD_FIXES = {
    habia: 'había', habian: 'habían', habiamos: 'habíamos',
    tenia: 'tenía', tenian: 'tenían', teniamos: 'teníamos',
    podia: 'podía', podian: 'podían', podiamos: 'podíamos',
    deberia: 'debería', deberian: 'deberían', deberiamos: 'deberíamos',
    estaria: 'estaría', estarian: 'estarían', estariamos: 'estaríamos',
    haria: 'haría', harian: 'harían', hariamos: 'haríamos',
    querria: 'querría', querrian: 'querrían',
    tendria: 'tendría', tendrian: 'tendrían', tendriamos: 'tendríamos',
    vendria: 'vendría', vendrian: 'vendrían',
    sabria: 'sabría', sabrian: 'sabrían',
    veria: 'vería', verian: 'verían',
    decia: 'decía', decian: 'decían',
    venia: 'venía', venian: 'venían',
    creia: 'creía', creian: 'creían',
    leia: 'leía', leian: 'leían',
    oia: 'oía', oian: 'oían',
    sentia: 'sentía', sentian: 'sentían',
    viviria: 'viviría', moriria: 'moriría',
    tambien: 'también', despues: 'después', ademas: 'además',
    quizas: 'quizás', jamas: 'jamás', todavia: 'todavía',
    asi: 'así', aqui: 'aquí', alli: 'allí', alla: 'allá', ahi: 'ahí',
    detras: 'detrás', atras: 'atrás', recien: 'recién', segun: 'según',
    comun: 'común', algun: 'algún', ningun: 'ningún',
    analisis: 'análisis', sintesis: 'síntesis', hipotesis: 'hipótesis',
    enfasis: 'énfasis', parentesis: 'paréntesis',
    codigo: 'código', codigos: 'códigos',
    metodo: 'método', metodos: 'métodos',
    pagina: 'página', paginas: 'páginas',
    parrafo: 'párrafo', parrafos: 'párrafos',
    capitulo: 'capítulo', capitulos: 'capítulos',
    articulo: 'artículo', articulos: 'artículos',
    proposito: 'propósito', propositos: 'propósitos',
    deposito: 'depósito', depositos: 'depósitos',
    vinculo: 'vínculo', vinculos: 'vínculos',
    vehiculo: 'vehículo', vehiculos: 'vehículos',
    obstaculo: 'obstáculo', obstaculos: 'obstáculos',
    espectaculo: 'espectáculo', oraculo: 'oráculo',
    ultimo: 'último', ultima: 'última', ultimos: 'últimos', ultimas: 'últimas',
    unico: 'único', unica: 'única', unicos: 'únicos', unicas: 'únicas',
    util: 'útil', utiles: 'útiles', inutil: 'inútil',
    facil: 'fácil', faciles: 'fáciles',
    dificil: 'difícil', dificiles: 'difíciles',
    fragil: 'frágil', agil: 'ágil', habil: 'hábil', debil: 'débil',
    movil: 'móvil', fosil: 'fósil', docil: 'dócil', fertil: 'fértil', esteril: 'estéril',
    portatil: 'portátil', versatil: 'versátil', tactil: 'táctil', volatil: 'volátil',
    verosimil: 'verosímil', lapiz: 'lápiz', arbol: 'árbol', carcel: 'cárcel',
    angel: 'ángel', azucar: 'azúcar', cesped: 'césped', huesped: 'huésped',
    trebol: 'trébol', tunel: 'túnel', marmol: 'mármol', caracter: 'carácter',
    crater: 'cráter', clímax: 'clímax', climax: 'clímax', torax: 'tórax',
    fenix: 'fénix', album: 'álbum', heroe: 'héroe', etereo: 'etéreo',
    poesia: 'poesía', epoca: 'época', epocas: 'épocas', exito: 'éxito', exitos: 'éxitos',
    indice: 'índice', indices: 'índices',
    imagenes: 'imágenes', jovenes: 'jóvenes', examenes: 'exámenes',
    origenes: 'orígenes', volumenes: 'volúmenes', resumenes: 'resúmenes',
    margenes: 'márgenes', ordenes: 'órdenes', crimenes: 'crímenes', germenes: 'gérmenes',
    proximo: 'próximo', proxima: 'próxima', proximos: 'próximos', proximas: 'próximas',
    minimo: 'mínimo', minima: 'mínima', maximo: 'máximo', maxima: 'máxima',
    basico: 'básico', basica: 'básica', basicos: 'básicos', basicas: 'básicas',
    clasico: 'clásico', clasica: 'clásica', clasicos: 'clásicos', clasicas: 'clásicas',
    grafico: 'gráfico', grafica: 'gráfica', graficos: 'gráficos', graficas: 'gráficas',
    tecnica: 'técnica', tecnicas: 'técnicas', tecnico: 'técnico', tecnicos: 'técnicos',
    logica: 'lógica', logico: 'lógico', musica: 'música', fisica: 'física',
    quimica: 'química', matematicas: 'matemáticas', matematica: 'matemática',
    biologia: 'biología', filosofia: 'filosofía', psicologia: 'psicología',
    geografia: 'geografía', tecnologia: 'tecnología', metodologia: 'metodología',
    economia: 'economía', energia: 'energía', teoria: 'teoría', categoria: 'categoría',
    semantico: 'semántico', semantica: 'semántica', sintactico: 'sintáctico',
    automatico: 'automático', automatica: 'automática',
    dinamico: 'dinámico', dinamica: 'dinámica', estatico: 'estático',
    historico: 'histórico', historica: 'histórica',
    cientifico: 'científico', cientifica: 'científica',
    academico: 'académico', academica: 'académica',
    economico: 'económico', economica: 'económica',
    politico: 'político', politica: 'política',
    simetrico: 'simétrico', simetrica: 'simétrica', simetricos: 'simétricos',
    asimetrico: 'asimétrico', asimetrica: 'asimétrica',
    estetico: 'estético', estetica: 'estética',
    electrico: 'eléctrico', electronico: 'electrónico', electronicos: 'electrónicos',
    mecanico: 'mecánico', organico: 'orgánico',
    fantastico: 'fantástico', dramatico: 'dramático', romantico: 'romántico',
    poetico: 'poético', epico: 'épico', lirico: 'lírico', comico: 'cómico',
    tragico: 'trágico', magico: 'mágico', mitico: 'mítico', mistico: 'místico',
    simbolico: 'simbólico', cronologico: 'cronológico', estrategico: 'estratégico',
    sistematico: 'sistemático', metodico: 'metódico', periodico: 'periódico',
    anonimo: 'anónimo', sinonimo: 'sinónimo', antonimo: 'antónimo',
    maquina: 'máquina', maquinas: 'máquinas', camara: 'cámara', camaras: 'cámaras',
    lampara: 'lámpara', lamparas: 'lámparas', brujula: 'brújula',
    sabado: 'sábado', sabados: 'sábados', miercoles: 'miércoles',
    dia: 'día', dias: 'días', frio: 'frío', vacio: 'vacío', tio: 'tío', tia: 'tía',
    corazon: 'corazón', razon: 'razón', cancion: 'canción', nacion: 'nación',
    region: 'región', religion: 'religión', legion: 'legión', opinion: 'opinión',
    union: 'unión', reunion: 'reunión', avion: 'avión', camion: 'camión',
    pasion: 'pasión', version: 'versión', sesion: 'sesión', mision: 'misión',
    vision: 'visión', fusion: 'fusión', ilusion: 'ilusión', confusion: 'confusión',
    tension: 'tensión', presion: 'presión', decision: 'decisión', revision: 'revisión',
    division: 'división', precision: 'precisión', extension: 'extensión',
    expresion: 'expresión', impresion: 'impresión', comprension: 'comprensión',
    conclusion: 'conclusión', discusion: 'discusión', dimension: 'dimensión',
    accion: 'acción', reaccion: 'reacción', funcion: 'función', emocion: 'emoción',
    nocion: 'noción', opcion: 'opción', leccion: 'lección', coleccion: 'colección',
    direccion: 'dirección', situacion: 'situación', condicion: 'condición',
    relacion: 'relación', creacion: 'creación', observacion: 'observación',
    presentacion: 'presentación', investigacion: 'investigación',
    organizacion: 'organización', configuracion: 'configuración',
    aplicacion: 'aplicación', administracion: 'administración',
    educacion: 'educación', comunicacion: 'comunicación',
    informacion: 'información', solucion: 'solución', evaluacion: 'evaluación',
    evolucion: 'evolución', revolucion: 'revolución', produccion: 'producción',
    construccion: 'construcción', destruccion: 'destrucción',
    instruccion: 'instrucción', introduccion: 'introducción',
    traduccion: 'traducción', descripcion: 'descripción', transicion: 'transición',
    posicion: 'posición', exposicion: 'exposición', proposicion: 'proposición',
    composicion: 'composición', oposicion: 'oposición', intuicion: 'intuición',
    atencion: 'atención', intencion: 'intención', invencion: 'invención',
    prevencion: 'prevención', convencion: 'convención', mencion: 'mención',
    proteccion: 'protección', eleccion: 'elección', seleccion: 'selección',
    perfeccion: 'perfección', conexion: 'conexión', reflexion: 'reflexión',
    excepcion: 'excepción', percepcion: 'percepción', recepcion: 'recepción',
    habitacion: 'habitación', estacion: 'estación', generacion: 'generación',
    narracion: 'narración', inspiracion: 'inspiración', imaginacion: 'imaginación',
    sensacion: 'sensación', tentacion: 'tentación',
    muchisimo: 'muchísimo', altisimo: 'altísimo', buenisimo: 'buenísimo',
    malisimo: 'malísimo', grandisimo: 'grandísimo', rapidisimo: 'rapidísimo',
    ultimamente: 'últimamente', unicamente: 'únicamente',
    facilmente: 'fácilmente', dificilmente: 'difícilmente',
    rapidamente: 'rápidamente', basicamente: 'básicamente',
    teoricamente: 'teóricamente', historicamente: 'históricamente',
    tecnicamente: 'técnicamente', logicamente: 'lógicamente',
    fisicamente: 'físicamente', magicamente: 'mágicamente',
    automaticamente: 'automáticamente',
    // Errores comunes de ortografía y tipografía en español
    hiba: 'iba', hivan: 'iban', hiban: 'iban',
    haiga: 'haya', haigan: 'hayan', llendo: 'yendo',
    haver: 'haber', aberia: 'avería',
    espectativa: 'expectativa', espectativas: 'expectativas',
    esplicar: 'explicar', esplicacion: 'explicación',
    estracto: 'extracto', escelente: 'excelente', escepcion: 'excepción',
    escojer: 'escoger', protejer: 'proteger', dirijir: 'dirigir',
    exijir: 'exigir', elejir: 'elegir', recojer: 'recoger', correjir: 'corregir',
    desicion: 'decisión', decicion: 'decisión', presicion: 'precisión',
    comprencion: 'comprensión', exprecion: 'expresión', imprecion: 'impresión',
    discucion: 'discusión', conclucion: 'conclusión', ocacion: 'ocasión',
    atravez: 'a través', atraves: 'a través', osea: 'o sea',
    enserio: 'en serio', apartir: 'a partir', sinembargo: 'sin embargo',
    aveces: 'a veces', talvez: 'tal vez', porfavor: 'por favor',
    derepente: 'de repente', amenudo: 'a menudo', almenos: 'al menos',
    encambio: 'en cambio', envano: 'en vano',
  };

  const ES_SPANISH_ONLY_FIXES = {
    tube: 'tuve',
    tubo: 'tuvo',
    acer: 'hacer',
    echo: 'hecho',
  };

  const EN_WORD_FIXES = {
    teh: 'the',
    recieve: 'receive',
    seperate: 'separate',
    occured: 'occurred',
    definately: 'definitely',
    accomodate: 'accommodate',
    enviroment: 'environment',
    goverment: 'government',
    untill: 'until',
    wich: 'which',
    thier: 'their',
    becouse: 'because',
    independant: 'independent',
    neccessary: 'necessary',
    oportunity: 'opportunity',
    profesional: 'professional',
    adress: 'address',
    arguement: 'argument',
    begining: 'beginning',
    beleive: 'believe',
    calender: 'calendar',
    catagory: 'category',
    changable: 'changeable',
    collegue: 'colleague',
    comming: 'coming',
    commitee: 'committee',
    completly: 'completely',
    concious: 'conscious',
    curiousity: 'curiosity',
    decieve: 'deceive',
    disapear: 'disappear',
    disapoint: 'disappoint',
    embarass: 'embarrass',
    existance: 'existence',
    experiance: 'experience',
    familar: 'familiar',
    finaly: 'finally',
    foriegn: 'foreign',
    fourty: 'forty',
    freind: 'friend',
    grammer: 'grammar',
    happend: 'happened',
    harrass: 'harass',
    humourous: 'humorous',
    immediatly: 'immediately',
    incidently: 'incidentally',
    inteligence: 'intelligence',
    intrest: 'interest',
    irresistable: 'irresistible',
    knowlege: 'knowledge',
    liesure: 'leisure',
    maintainance: 'maintenance',
    millenium: 'millennium',
    miniscule: 'minuscule',
    mispell: 'misspell',
    noticable: 'noticeable',
    ocasion: 'occasion',
    parrallel: 'parallel',
    perseverence: 'perseverance',
    posession: 'possession',
    prefered: 'preferred',
    priviledge: 'privilege',
    pronounciation: 'pronunciation',
    publically: 'publicly',
    realy: 'really',
    refered: 'referred',
    religous: 'religious',
    repitition: 'repetition',
    resistence: 'resistance',
    rythm: 'rhythm',
    secratary: 'secretary',
    similiar: 'similar',
    sincerly: 'sincerely',
    succesful: 'successful',
    suprise: 'surprise',
    tommorow: 'tomorrow',
    tounge: 'tongue',
    truely: 'truly',
    unfortunatly: 'unfortunately',
    usefull: 'useful',
    wierd: 'weird',
  };

  const SUFFIX_EXCEPTIONS = new Set([
    'cion', 'sion', 'logia', 'grafia', 'fission', 'mission', 'session',
    'passion', 'version', 'vision', 'tension', 'fusion', 'mansion',
    'motion', 'action', 'nation', 'option', 'section', 'station', 'fashion',
  ]);

  const STOP_ES = /\b(el|la|los|las|de|del|que|y|en|un|una|por|para|con|como|pero|su)\b/gi;
  const STOP_EN = /\b(the|and|of|to|in|is|that|it|for|with|as|was|are|this|from)\b/gi;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function svgIcon(pathD, viewBox = '0 0 24 24', size = 14) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.85');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('shape-rendering', 'geometricPrecision');
    svg.style.pointerEvents = 'none';
    svg.style.flexShrink = '0';
    svg.setAttribute('aria-hidden', 'true');
    pathD.split('|').forEach(d => {
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', d.trim());
      svg.appendChild(p);
    });
    return svg;
  }
  AEGIS_SHARED.svgIcon = svgIcon;

  function matchCase(source, target) {
    if (!target) return '';
    if (!source) return target;
    if (source.length > 1 && source === source.toUpperCase() && /[A-ZÁÉÍÓÚÜÑ]/.test(source)) {
      return target.toUpperCase();
    }
    if (source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
      return target[0].toUpperCase() + target.slice(1);
    }
    return target;
  }

  function getStrataState() {
    if (typeof state !== 'undefined') return state;
    return window.state || null;
  }

  function toast(msg) {
    if (typeof window.showToast === 'function') {
      window.showToast(msg);
    }
  }

  function debounce(fn, waitMs) {
    let timer = null;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), waitMs);
    };
  }

  // =========================================================================
  // 1. SINCRONIZACIÓN DE TEMA & PUENTES AEGIS
  // =========================================================================

  const THEME_ALIASES = {
    'theme-rhodes': 'theme-obsidian',
    'theme-endfield': 'theme-dusk',
    'theme-cyber': 'theme-synthwave',
    'theme-imperial': 'theme-victorian',
  };

  function normalizeTheme(themeId) {
    const raw = typeof themeId === 'string' ? themeId.trim() : '';
    const resolved = THEME_ALIASES[raw] || raw;
    if (resolved && VALID_THEMES.has(resolved)) {
      return resolved;
    }
    return 'theme-obsidian';
  }

  function applyTheme(themeId) {
    const clean = normalizeTheme(themeId);
    if (document.documentElement) {
      document.documentElement.dataset.aegisTheme = clean;
    }
    if (document.body) {
      document.body.dataset.aegisTheme = clean;
      document.body.classList.toggle('aegis-theme-frosted', clean === 'theme-frosted');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.theme, clean);
    } catch { /* ignore */ }
    try {
      window.StrataThemes?.applyHomePalette?.();
    } catch { /* ignore */ }
    return clean;
  }

  function syncEmbeddedFlag() {
    const embedded = Boolean(window.strataDesktop?.embeddedInAegis);
    document.body.dataset.embeddedAegis = embedded ? 'true' : 'false';
    return embedded;
  }

  window.__aegisSyncTheme = themeId => {
    applyTheme(themeId);
  };

  window.__aegisSetEmbeddedActive = active => {
    syncEmbeddedFlag();
    document.body.classList.toggle('aegis-paused', !active);
    if (active) {
      scheduleHudRefresh();
      scheduleSpellCheck();
    }
  };

  function showAegisUnsavedExitModal(st) {
    return new Promise((resolve) => {
      document.getElementById('aegis-unsaved-exit-modal')?.remove();
      const lang = (window.StrataI18n?.language || st?.config?.language || 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
      const txt = lang === 'en'
        ? {
            title: 'Unsaved manuscript changes',
            body: 'You have unsaved edits in your current project. What would you like to do before leaving Strata?',
            save: 'Save & Leave',
            discard: 'Leave Without Saving',
            cancel: 'Cancel',
          }
        : {
            title: 'Cambios sin guardar en el manuscrito',
            body: 'Tienes modificaciones sin guardar en el proyecto actual. ¿Qué deseas hacer antes de salir de Strata?',
            save: 'Guardar y salir',
            discard: 'Salir sin guardar',
            cancel: 'Cancelar',
          };

      const backdrop = document.createElement('div');
      backdrop.id = 'aegis-unsaved-exit-modal';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.style.cssText = [
        'position:fixed',
        'inset:0',
        'z-index:9999',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'background:rgba(6,8,14,0.74)',
        'padding:20px',
      ].join(';');

      const card = document.createElement('div');
      card.style.cssText = [
        'width:min(460px,100%)',
        'background:var(--bg-elev,#161b26)',
        'color:var(--text,#e2e8f0)',
        'border:1px solid var(--line-strong,rgba(255,255,255,0.18))',
        'border-radius:16px',
        'padding:22px 24px',
        'box-shadow:0 24px 64px rgba(0,0,0,0.55)',
        'display:flex',
        'flex-direction:column',
        'gap:14px',
      ].join(';');

      const heading = document.createElement('h3');
      heading.style.cssText = 'margin:0;font-size:17px;font-weight:700;color:var(--text,#fff);';
      heading.textContent = txt.title;

      const msg = document.createElement('p');
      msg.style.cssText = 'margin:0;font-size:13.5px;line-height:1.5;color:var(--text-muted,#94a3b8);';
      msg.textContent = txt.body;

      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;margin-top:6px;';

      const makeBtn = (choice, label, variantCss) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.exitChoice = choice;
        btn.textContent = label;
        btn.style.cssText = [
          'padding:8px 14px',
          'border-radius:10px',
          'font-size:12.5px',
          'font-weight:600',
          'cursor:pointer',
          'border:1px solid var(--line-strong,rgba(255,255,255,0.16))',
          variantCss,
        ].join(';');
        return btn;
      };

      const cancelBtn = makeBtn('cancel', txt.cancel, 'background:transparent;color:var(--text,#e2e8f0);');
      const discardBtn = makeBtn('discard', txt.discard, 'background:rgba(239,68,68,0.14);color:#fca5a5;border-color:rgba(239,68,68,0.35);');
      const saveBtn = makeBtn('save', txt.save, 'background:var(--accent,#d4af37);color:#0b0f17;border-color:transparent;');

      let settled = false;
      const finish = (choiceResult) => {
        if (settled) return;
        settled = true;
        document.removeEventListener('keydown', onKeyDown, true);
        backdrop.remove();
        resolve(choiceResult);
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      };
      document.addEventListener('keydown', onKeyDown, true);

      cancelBtn.addEventListener('click', () => finish(false));
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) finish(false);
      });
      discardBtn.addEventListener('click', () => {
        try {
          if (st?.meta) st.meta.dirty = false;
          if (typeof updateDirtyIndicator === 'function') updateDirtyIndicator();
        } catch (_) {}
        finish(true);
      });
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        discardBtn.disabled = true;
        cancelBtn.disabled = true;
        try {
          const ok = typeof commitProjectSave === 'function' ? await commitProjectSave(true) : true;
          if (ok && st?.meta) {
            st.meta.dirty = false;
            if (typeof updateDirtyIndicator === 'function') updateDirtyIndicator();
          }
          finish(Boolean(ok));
        } catch (_) {
          finish(false);
        }
      });

      actions.append(cancelBtn, discardBtn, saveBtn);
      card.append(heading, msg, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);
      saveBtn.focus();
    });
  }

  let _aegisExitPromptBusy = false;
  async function confirmAegisExitWithSave() {
    if (_aegisExitPromptBusy) return false;
    const isEditorOpen = !document.body.classList.contains('home-open') && !document.body.classList.contains('aegis-on-home');
    const st = typeof state !== 'undefined' ? state : window.state;
    if (!isEditorOpen || !st?.meta?.dirty) return true;
    _aegisExitPromptBusy = true;
    try {
      return Boolean(await showAegisUnsavedExitModal(st));
    } finally {
      _aegisExitPromptBusy = false;
    }
  }

  function syncBridgeSessionMeta() {
    if (!window.pyBridge) return;
    const isHome = document.body.classList.contains('home-open') || document.body.classList.contains('aegis-on-home');
    const st = typeof state !== 'undefined' ? state : window.state;
    const rawTitle = (document.getElementById('doc-title')?.value || st?.project?.document?.title || st?.project?.meta?.title || '').trim();
    const cleanTitle = isHome ? '' : (rawTitle || 'Manuscrito');
    const isDirty = Boolean(!isHome && st?.meta?.dirty);
    try {
      if (typeof window.pyBridge.setDocTitle === 'function') {
        window.pyBridge.setDocTitle(cleanTitle);
      }
      if (typeof window.pyBridge.setDirty === 'function') {
        window.pyBridge.setDirty(isDirty);
      }
    } catch (_) { /* ignore */ }
  }

  function prepareBackgroundPause() {
    try {
      if (typeof window.syncDOMPagesToState === 'function') {
        window.syncDOMPagesToState();
      }
      const st = typeof state !== 'undefined' ? state : window.state;
      if (st?.meta?.dirty && st?.meta?.filePath && typeof window.scheduleProjectSave === 'function') {
        window.scheduleProjectSave();
      }
    } catch (_) { /* ignore */ }
    syncBridgeSessionMeta();
  }

  window.__aegisReturnToHub = () => {
    prepareBackgroundPause();
    if (window.pyBridge && typeof window.pyBridge.returnToHub === 'function') {
      window.pyBridge.returnToHub();
    } else {
      toast('Regresando al Hub de AEGIS…');
    }
  };

  window.__aegisSwitchApp = (appId, viewId = '') => {
    prepareBackgroundPause();
    const targetApp = String(appId || 'hub').trim() || 'hub';
    const targetView = String(viewId || '').trim();
    if (window.pyBridge && typeof window.pyBridge.switchAegisApp === 'function') {
      window.pyBridge.switchAegisApp(targetApp, targetView);
    } else if (window.pyBridge && typeof window.pyBridge.returnToHub === 'function') {
      window.pyBridge.returnToHub();
    }
  };

  window.__aegisOpenSettings = () => {
    if (window.pyBridge && typeof window.pyBridge.openAegisSettings === 'function') {
      window.pyBridge.openAegisSettings();
    } else {
      toast('Abre Configuración desde la barra lateral de AEGIS.');
    }
  };

  window.__aegisQuitApp = () => {
    if (window.pyBridge && typeof window.pyBridge.quitApp === 'function') {
      window.pyBridge.quitApp();
    } else {
      window.close();
    }
  };

  window.__aegisSetTheme = themeId => {
    const clean = applyTheme(themeId);
    if (window.pyBridge && typeof window.pyBridge.setAegisTheme === 'function') {
      window.pyBridge.setAegisTheme(clean);
    }
  };

  // =========================================================================
  // 2. MODOS VISUALES CREATIVOS (ATELIER FLOTANTE, BENTO, CINTA CÁPSULA)
  // =========================================================================

  function getSavedUiMode() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.uiMode);
      if (saved && VALID_MODES.has(saved)) return saved;
    } catch { /* ignore */ }
    return 'atelier';
  }

  let currentUiMode = getSavedUiMode();
  let activeDrawerTab = null;

  function setStrataUiMode(mode, silent = false) {
    const clean = VALID_MODES.has(mode) ? mode : 'atelier';
    currentUiMode = clean;
    document.body.dataset.strataUiMode = clean;
    activeDrawerTab = null;
    document.body.classList.remove('atelier-drawer-open');
    const pop = document.getElementById('aegis-atelier-popover');
    if (pop) {
      pop.hidden = true;
      pop.classList.remove('is-open');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.uiMode, clean);
    } catch { /* ignore */ }
    syncUiModeIndicators();
    scheduleHudRefresh();
    if (!silent) {
      const meta = UI_MODE_META.find(m => m.id === clean);
      if (meta) toast(`Interfaz: ${meta.title}`);
    }
  }

  function applyAnimationsMode(mode) {
    if (!document.body) return 'anim-full';
    const raw = String(mode || '').trim();
    const clean = (raw === 'anim-reduced' || raw === 'anim-subtle' || raw === 'anim-full') ? raw : 'anim-full';
    document.body.classList.remove('anim-full', 'anim-subtle', 'anim-reduced');
    document.body.classList.add(clean);
    document.body.dataset.aegisAnim = clean;
    try { localStorage.setItem(STORAGE_KEYS.animations, clean); } catch (_) {}
    return clean;
  }

  function getSavedAnimationsMode() {
    try {
      return localStorage.getItem(STORAGE_KEYS.animations) || 'anim-full';
    } catch (_) {
      return 'anim-full';
    }
  }

  AEGIS_SHARED.applyAnimationsMode = applyAnimationsMode;
  AEGIS_SHARED.getSavedAnimationsMode = getSavedAnimationsMode;
  window.__aegisSyncAnimations = applyAnimationsMode;

  window.addEventListener('aegis:apply-strata-prefs', (ev) => {
    const p = ev?.detail || {};
    if (p.uiMode && VALID_MODES.has(p.uiMode)) {
      setStrataUiMode(p.uiMode, true);
    }
    if (p.animations) {
      applyAnimationsMode(p.animations);
    }
    if (typeof p.liveSpell === 'boolean') {
      try { setLiveSpellEnabled(p.liveSpell); } catch (_) {}
      try { refreshAllSpellHighlights(); } catch (_) {}
    }
    if (p.paperFont && document.body) {
      try {
        if (typeof state !== 'undefined' && state?.project?.styles) {
          state.project.styles.fontFamily = p.paperFont;
        }
        document.documentElement.style.setProperty('--doc-font', p.paperFont);
      } catch (_) {}
    }
    if (p.lineHeight && document.documentElement) {
      try {
        document.documentElement.style.setProperty('--doc-line-height', String(p.lineHeight));
      } catch (_) {}
    }
  });

  function syncUiModeIndicators() {
    document.querySelectorAll('.aegis-ui-mode-btn[data-ui-mode]').forEach(btn => {
      const active = btn.dataset.uiMode === currentUiMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.querySelectorAll('.aegis-mode-card[data-ui-mode]').forEach(card => {
      const active = card.dataset.uiMode === currentUiMode;
      card.classList.toggle('active', active);
      card.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    document.querySelectorAll('#aegis-atelier-dock .pill-drawer[data-atelier-tab]').forEach(pill => {
      const isOpen = document.body.classList.contains('atelier-drawer-open') && pill.dataset.atelierTab === activeDrawerTab;
      pill.classList.toggle('is-open', isOpen);
      pill.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
  }

  function runEditorAction(cmd, val) {
    if (typeof window.executeRibbonCommand === 'function') {
      try {
        window.executeRibbonCommand(cmd, val);
        return;
      } catch { /* fallback below */ }
    }
    const selBtn = document.querySelector(`#ribbon [data-cmd="${cmd}"]`);
    if (selBtn) {
      selBtn.click();
      return;
    }
    try {
      if (cmd === 'heading') {
        document.execCommand('formatBlock', false, val || 'h2');
      } else if (cmd === 'blockquote') {
        document.execCommand('formatBlock', false, 'blockquote');
      } else {
        document.execCommand(cmd, false, val ?? null);
      }
    } catch { /* ignore */ }
  }

  function openStrataRibbonTab(atelierKey) {
    const drawerOpen = document.body.classList.contains('atelier-drawer-open');
    if (drawerOpen && activeDrawerTab === atelierKey) {
      activeDrawerTab = null;
      document.body.classList.remove('atelier-drawer-open');
      syncUiModeIndicators();
      return;
    }

    const aliasMap = {
      inicio: ['home', 'inicio', 'estilo', 'formato', 'texto'],
      insertar: ['insert', 'insertar'],
      hoja: ['page', 'hoja', 'diseno', 'design', 'página'],
      referencias: ['references', 'referencias', 'citas'],
      estructura: ['view', 'vista', 'estructura', 'layers', 'capas'],
    };

    const aliases = aliasMap[atelierKey] || [atelierKey];
    const rtabs = Array.from(document.querySelectorAll('#ribbon-tabs .rtab, #ribbon-tabs button'));
    const match = rtabs.find(btn => {
      const tabAttr = (btn.dataset.tab || '').toLowerCase();
      const text = (btn.textContent || '').trim().toLowerCase();
      return aliases.some(a => tabAttr.includes(a) || text.includes(a));
    }) || rtabs[0];

    if (match) {
      match.click();
    }
    activeDrawerTab = atelierKey;
    document.body.classList.add('atelier-drawer-open');
    syncUiModeIndicators();
  }

  function mountAtelierWorkspace() {
    const center = document.getElementById('center');
    if (!center) return;

    const editorScroll = document.getElementById('editor-scroll');
    const bottomBar = document.getElementById('bottom-bar');

    if (!document.getElementById('aegis-atelier-dock')) {
      const dock = el('div', 'aegis-atelier-dock');
      dock.id = 'aegis-atelier-dock';
      dock.setAttribute('role', 'toolbar');
      dock.setAttribute('aria-label', 'Isla de herramientas Atelier');

      const fmtGroup = el('div', 'atelier-group');
      const quickBtns = [
        { label: 'H1', title: 'Título principal', run: () => runEditorAction('heading', 'h1') },
        { label: 'H2', title: 'Subtítulo', run: () => runEditorAction('heading', 'h2') },
        { label: 'N', title: 'Negrita (Ctrl+B)', run: () => runEditorAction('bold') },
        { label: 'K', title: 'Cursiva (Ctrl+I)', run: () => runEditorAction('italic') },
        { label: 'S', title: 'Subrayado (Ctrl+U)', run: () => runEditorAction('underline') },
        { label: 'Lista', title: 'Lista con viñetas', run: () => runEditorAction('insertUnorderedList') },
        { label: 'Cita', title: 'Bloque de cita', run: () => runEditorAction('blockquote') },
      ];
      quickBtns.forEach(item => {
        const b = el('button', 'atelier-btn', item.label);
        b.type = 'button';
        b.title = item.title;
        b.addEventListener('mousedown', e => e.preventDefault());
        b.addEventListener('click', () => {
          item.run();
          scheduleHudRefresh();
        });
        fmtGroup.appendChild(b);
      });

      const sep1 = el('span', 'atelier-sep');
      const drawerGroup = el('div', 'atelier-group');
      const drawers = [
        { key: 'inicio', label: 'Texto' },
        { key: 'insertar', label: 'Insertar' },
        { key: 'hoja', label: 'Página' },
        { key: 'referencias', label: 'Citas' },
        { key: 'estructura', label: 'Vista' },
      ];
      drawers.forEach(d => {
        const pill = el('button', 'atelier-btn pill-drawer', d.label);
        pill.type = 'button';
        pill.dataset.atelierTab = d.key;
        pill.title = `Desplegar herramientas de ${d.label}`;
        pill.addEventListener('mousedown', e => e.preventDefault());
        pill.addEventListener('click', () => openStrataRibbonTab(d.key));
        drawerGroup.appendChild(pill);
      });

      const sep2 = el('span', 'atelier-sep');
      const actionGroup = el('div', 'atelier-group');

      if (typeof window.createMarginNoteAtSelection === 'function') {
        const noteBtn = el('button', 'atelier-btn', '+ Nota');
        noteBtn.type = 'button';
        noteBtn.title = 'Nota al margen en la selección';
        noteBtn.addEventListener('mousedown', e => e.preventDefault());
        noteBtn.addEventListener('click', () => window.createMarginNoteAtSelection?.());
        actionGroup.appendChild(noteBtn);
      }

      const undoBtn = el('button', 'atelier-btn', '↺');
      undoBtn.type = 'button';
      undoBtn.title = 'Deshacer (Ctrl+Z)';
      undoBtn.addEventListener('mousedown', e => e.preventDefault());
      undoBtn.addEventListener('click', () => runEditorAction('undo'));

      const redoBtn = el('button', 'atelier-btn', '↻');
      redoBtn.type = 'button';
      redoBtn.title = 'Rehacer (Ctrl+Y)';
      redoBtn.addEventListener('mousedown', e => e.preventDefault());
      redoBtn.addEventListener('click', () => runEditorAction('redo'));

      const dictBtn = el('button', 'atelier-btn', 'Ortografía');
      dictBtn.type = 'button';
      dictBtn.title = 'Abrir Corrector y Diccionario Inteligente';
      dictBtn.addEventListener('click', () => window.StrataSmartDictionary.openModal());

      actionGroup.append(undoBtn, redoBtn, dictBtn);
      dock.append(fmtGroup, sep1, drawerGroup, sep2, actionGroup);

      if (editorScroll && editorScroll.parentNode) {
        editorScroll.parentNode.insertBefore(dock, editorScroll);
      } else {
        center.prepend(dock);
      }
    }

    if (!document.getElementById('aegis-atelier-hud')) {
      const hud = el('div', 'aegis-atelier-hud');
      hud.id = 'aegis-atelier-hud';

      const cluster = el('div', 'hud-metric-cluster');

      const wordsMetric = el('span', 'hud-metric');
      const wordsStrong = el('strong', '', '0');
      wordsStrong.id = 'aegis-hud-words';
      wordsMetric.append(wordsStrong, document.createTextNode(' palabras'));

      const readMetric = el('span', 'hud-metric');
      const readStrong = el('strong', '', '1');
      readStrong.id = 'aegis-hud-read';
      readMetric.append(readStrong, document.createTextNode(' min lectura'));

      const sheetMetric = el('span', 'hud-metric');
      const sheetStrong = el('strong', '', '1');
      sheetStrong.id = 'aegis-hud-sheets';
      sheetMetric.append(sheetStrong, document.createTextNode(' hojas'));

      const layerPill = el('span', 'hud-layer-pill', 'Capa: Manuscrito');
      layerPill.id = 'aegis-hud-layer';
      layerPill.title = 'Estado de capa activa';

      cluster.append(wordsMetric, readMetric, sheetMetric, layerPill);

      const spellBtn = el('button', 'hud-spell-btn', '✓ Ortografía limpia');
      spellBtn.type = 'button';
      spellBtn.id = 'aegis-hud-spell-btn';
      spellBtn.title = 'Abrir Corrector y Diccionario AEGIS';
      spellBtn.addEventListener('click', () => window.StrataSmartDictionary.openModal());

      hud.append(cluster, spellBtn);
      if (bottomBar && bottomBar.parentNode) {
        bottomBar.parentNode.insertBefore(hud, bottomBar);
      } else {
        center.appendChild(hud);
      }
    }

    syncUiModeIndicators();
  }

  function refreshAtelierHud() {
    const wordsEl = document.getElementById('aegis-hud-words');
    const readEl = document.getElementById('aegis-hud-read');
    const sheetsEl = document.getElementById('aegis-hud-sheets');
    const layerEl = document.getElementById('aegis-hud-layer');
    if (!wordsEl) return;

    const editors = getEditableRoots();
    let totalWords = 0;
    editors.forEach(ed => {
      const txt = (ed.innerText || '').trim();
      if (txt) {
        const tokens = txt.match(/\S+/g);
        totalWords += tokens ? tokens.length : 0;
      }
    });

    wordsEl.textContent = totalWords.toLocaleString('es-AR');
    if (readEl) readEl.textContent = String(Math.max(1, Math.round(totalWords / 200)));

    const sheetCount = getStrataState()?.project?.document?.sheets?.length
      || document.querySelectorAll('.a4-page, .page-editor').length
      || 1;
    if (sheetsEl) sheetsEl.textContent = String(sheetCount);

    const activeLayer = typeof window.getActiveLayer === 'function'
      ? window.getActiveLayer()
      : null;
    if (layerEl) {
      layerEl.textContent = `Capa: ${activeLayer?.name || 'Manuscrito'}`;
    }
  }

  const scheduleHudRefresh = debounce(refreshAtelierHud, 220);

  // =========================================================================
  // 3. TITLEBAR SIMÉTRICA & CONTROLES UNIFICADOS
  // =========================================================================

  function enhanceTitlebar() {
    const titlebar = document.getElementById('titlebar');
    if (!titlebar) return;

    const tbLeft = titlebar.querySelector('.tb-left');
    const tbRight = titlebar.querySelector('.tb-right');
    const tbDrag = document.getElementById('tb-drag') || titlebar.querySelector('.tb-drag');

    if (tbLeft && !document.getElementById('aegis-hub-back-btn')) {
      const backBtn = el('button', 'aegis-hub-btn');
      backBtn.type = 'button';
      backBtn.id = 'aegis-hub-back-btn';
      backBtn.title = 'Volver al inicio de Strata Studio (Tus proyectos .strata)';
      backBtn.append(
        svgIcon('M15 18l-6-6 6-6|M9 12h12', '0 0 24 24', 13),
        el('span', '', 'Strata')
      );
      backBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        window.__aegisSwitchApp('strata', 'strata-home');
      });

      const appPill = el('span', 'aegis-app-pill', 'EDITOR');
      appPill.id = 'aegis-app-pill';

      const quickNav = el('div', 'aegis-quick-app-switch');
      quickNav.id = 'aegis-quick-app-switch';
      quickNav.setAttribute('role', 'navigation');
      quickNav.setAttribute('aria-label', 'Cambiar de módulo sin cerrar Strata');
      [
        {
          id: 'strata',
          viewId: 'strata-wiki',
          label: '📚 Wiki',
          tip: 'Abrir la Wiki conectada a este archivo .strata',
          d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20|M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
        },
        {
          id: 'hub',
          viewId: '',
          label: 'Hub',
          tip: 'Ir al Hub principal de Apex',
          d: 'M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
        },
        {
          id: 'growth',
          viewId: '',
          label: 'Desarrollo',
          tip: 'Ir a Desarrollo Personal sin cerrar el proyecto',
          d: 'M12 22c5.52 0 10-4.48 10-10S17.52 2 12 2 2 6.48 2 12s4.48 10 10 10z|M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
        },
        {
          id: 'finance',
          viewId: '',
          label: 'Finanzas',
          tip: 'Ir a Finanzas sin cerrar el proyecto',
          d: 'M3 17l6-6 4 4 8-8|M17 7h4v4',
        },
      ].forEach(app => {
        const qBtn = el('button', 'aegis-quick-app-btn');
        qBtn.type = 'button';
        qBtn.dataset.switchApp = app.viewId || app.id;
        qBtn.title = app.tip;
        qBtn.append(svgIcon(app.d, '0 0 24 24', 12), el('span', 'aegis-qapp-lbl', app.label));
        qBtn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          if (app.id === 'hub') {
            window.__aegisReturnToHub();
          } else {
            window.__aegisSwitchApp(app.id, app.viewId || '');
          }
        });
        quickNav.appendChild(qBtn);
      });

      const nativeHomeBtn = document.getElementById('btn-home');
      if (nativeHomeBtn) {
        // El botón Hub / Strata de la barra unificada ya cumple la vuelta al inicio
        nativeHomeBtn.style.display = 'none';
        nativeHomeBtn.setAttribute('aria-hidden', 'true');
        nativeHomeBtn.setAttribute('data-apex-hidden-home', '1');
      }
      const nativeBrandHome = document.getElementById('brand-home');
      if (nativeBrandHome) {
        nativeBrandHome.addEventListener('click', ev => {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          window.__aegisSwitchApp('strata', 'strata-home');
        }, true);
      }

      tbLeft.prepend(backBtn, appPill, quickNav);
    }

    let tbCenter = document.getElementById('tb-drag') || titlebar.querySelector('.tb-center');
    if (tbCenter) {
      tbCenter.classList.add('tb-center');
    } else {
      tbCenter = el('div', 'tb-drag tb-center');
      tbCenter.id = 'tb-drag';
      if (tbRight && tbRight.parentNode === titlebar) {
        titlebar.insertBefore(tbCenter, tbRight);
      } else {
        titlebar.appendChild(tbCenter);
      }
    }

    if (!tbCenter.querySelector('.aegis-ui-mode-pill')) {
      const pillGroup = el('div', 'aegis-ui-mode-pill');
      pillGroup.setAttribute('role', 'group');
      pillGroup.setAttribute('aria-label', 'Modo visual de Strata');

      const icons = {
        atelier: 'M12 2.5l1.9 5.1L19 9.5l-5.1 1.9L12 16.5l-1.9-5.1L5 9.5l5.1-1.9z|M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
        bento: 'M3 4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z|M13 4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1z|M3 14a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z|M13 14a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1z',
        ribbon: 'M3 4.5a1.5 1.5 0 0 1 1.5-1.5h15A1.5 1.5 0 0 1 21 4.5v3a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 7.5z|M3 12.5a1.5 1.5 0 0 1 1.5-1.5h15a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19.5z',
      };

      UI_MODE_META.forEach(mode => {
        const btn = el('button', 'aegis-ui-mode-btn');
        btn.type = 'button';
        btn.dataset.uiMode = mode.id;
        btn.title = `${mode.title}: ${mode.desc}`;
        btn.append(
          svgIcon(icons[mode.id] || icons.atelier, '0 0 24 24', 12),
          el('span', 'mode-lbl', mode.shortLabel)
        );
        btn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          setStrataUiMode(mode.id, false);
        });
        pillGroup.appendChild(btn);
      });

      tbCenter.appendChild(pillGroup);
    }

    if (tbRight) {
      const accountBtn = document.getElementById('account-button');
      if (accountBtn) {
        accountBtn.hidden = true;
        accountBtn.setAttribute('aria-hidden', 'true');
      }

      const winControls = tbRight.querySelector('.win-controls');

      if (!document.getElementById('aegis-dict-trigger')) {
        const dictBtn = el('button', 'aegis-dict-trigger');
        dictBtn.type = 'button';
        dictBtn.id = 'aegis-dict-trigger';
        dictBtn.title = 'Abrir Corrector Ortográfico y Diccionario Inteligente AEGIS';
        const badge = el('span', 'aegis-dict-badge', '0');
        badge.id = 'aegis-dict-badge';
        dictBtn.append(
          svgIcon('M4 19.5A2.5 2.5 0 0 1 6.5 17H20|M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z', '0 0 24 24', 13),
          el('span', '', 'Diccionario'),
          badge
        );
        dictBtn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          window.StrataSmartDictionary.openModal();
        });
        if (winControls && winControls.parentNode === tbRight) tbRight.insertBefore(dictBtn, winControls);
        else tbRight.appendChild(dictBtn);
      }

      if (!document.getElementById('aegis-strata-help-btn')) {
        const helpBtn = el('button', 'aegis-strata-help-btn', '?');
        helpBtn.type = 'button';
        helpBtn.id = 'aegis-strata-help-btn';
        helpBtn.title = '¿Cómo usar Strata? Guía rápida';
        helpBtn.setAttribute('aria-label', '¿Cómo usar Strata?');
        helpBtn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof window.__aegisOpenStrataHelp === 'function') {
            window.__aegisOpenStrataHelp();
          }
        });
        if (winControls && winControls.parentNode === tbRight) tbRight.insertBefore(helpBtn, winControls);
        else tbRight.appendChild(helpBtn);
      }

      if (!document.getElementById('aegis-settings-btn')) {
        const settingsBtn = el('button', 'aegis-settings-btn');
        settingsBtn.type = 'button';
        settingsBtn.id = 'aegis-settings-btn';
        settingsBtn.title = 'Abrir Configuración unificada de AEGIS // TERMINAL';
        settingsBtn.append(
          svgIcon('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z|M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.4 1.09H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z', '0 0 24 24', 13),
          el('span', '', 'AEGIS')
        );
        settingsBtn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          window.__aegisOpenSettings();
        });
        if (winControls && winControls.parentNode === tbRight) tbRight.insertBefore(settingsBtn, winControls);
        else tbRight.appendChild(settingsBtn);
      }
    }

    syncUiModeIndicators();
  }

  // =========================================================================
  // 4. SELECCIÓN MÚLTIPLE DE PROYECTOS PARA ELIMINAR JUNTOS
  // =========================================================================

  const batchState = {
    selecting: false,
    selected: new Set(),
  };

  function resolveRecentCardPath(card, indexHint) {
    if (!card) return '';
    const direct = card.dataset?.filePath
      || card.dataset?.path
      || card.querySelector('.rc-file')?.getAttribute('title')
      || card.querySelector('.rc-file')?.title
      || card.querySelector('[data-file-path]')?.dataset?.filePath;
    if (direct) return direct;

    const list = getStrataState()?.ui?.recentProjects;
    if (Array.isArray(list)) {
      const titleText = (card.querySelector('.rc-title, .book125-title')?.textContent || '').trim();
      if (titleText) {
        const byTitle = list.find(p => p.title === titleText || p.file_name === titleText);
        if (byTitle?.file_path) return byTitle.file_path;
      }
      if (Number.isInteger(indexHint) && list[indexHint]?.file_path) {
        return list[indexHint].file_path;
      }
    }
    return '';
  }

  function ensureBatchBar() {
    const pane = document.getElementById('home-pane-recent');
    const grid = document.getElementById('home-recent-grid');
    if (!pane || !grid) return null;

    let bar = document.getElementById('aegis-batch-bar');
    if (!bar) {
      bar = el('div', 'aegis-batch-bar');
      bar.id = 'aegis-batch-bar';

      const left = el('div', 'aegis-batch-left');
      const toggleBtn = el('button', 'btn', 'Seleccionar varios');
      toggleBtn.type = 'button';
      toggleBtn.id = 'aegis-batch-toggle';
      toggleBtn.addEventListener('click', () => {
        batchState.selecting = !batchState.selecting;
        if (!batchState.selecting) batchState.selected.clear();
        syncRecentBatchUi();
      });

      const selectAllBtn = el('button', 'btn', 'Seleccionar todos');
      selectAllBtn.type = 'button';
      selectAllBtn.id = 'aegis-batch-select-all';
      selectAllBtn.addEventListener('click', () => {
        batchState.selecting = true;
        const cards = Array.from(document.querySelectorAll('#home-recent-grid .recent-card'));
        const allPaths = cards.map((c, idx) => resolveRecentCardPath(c, idx)).filter(Boolean);
        const everySelected = allPaths.length > 0 && allPaths.every(p => batchState.selected.has(p));
        if (everySelected) {
          batchState.selected.clear();
        } else {
          allPaths.forEach(p => batchState.selected.add(p));
        }
        syncRecentBatchUi();
      });

      const countBadge = el('span', 'aegis-batch-count', '0 seleccionados');
      countBadge.id = 'aegis-batch-count';

      const hint = el('span', 'aegis-batch-hint', 'Marca tarjetas para quitar de recientes o eliminar juntos');
      hint.id = 'aegis-batch-hint';

      left.append(toggleBtn, selectAllBtn, countBadge, hint);

      const right = el('div', 'aegis-batch-right');
      const removeRecentBtn = el('button', 'btn', 'Quitar de recientes');
      removeRecentBtn.type = 'button';
      removeRecentBtn.id = 'aegis-batch-remove';
      removeRecentBtn.addEventListener('click', () => executeBatchRemoveRecent());

      const deleteDiskBtn = el('button', 'btn aegis-btn-danger', 'Eliminar del disco');
      deleteDiskBtn.type = 'button';
      deleteDiskBtn.id = 'aegis-batch-delete';
      deleteDiskBtn.addEventListener('click', () => openBatchDeleteConfirmDialog());

      const cancelBtn = el('button', 'btn', 'Cancelar');
      cancelBtn.type = 'button';
      cancelBtn.id = 'aegis-batch-cancel';
      cancelBtn.addEventListener('click', () => {
        batchState.selecting = false;
        batchState.selected.clear();
        syncRecentBatchUi();
      });

      right.append(removeRecentBtn, deleteDiskBtn, cancelBtn);
      bar.append(left, right);
      (grid.parentNode || pane).insertBefore(bar, grid);
    }

    if (!grid.dataset.aegisBatchBound) {
      grid.dataset.aegisBatchBound = 'true';
      // Fase de captura: intercepta clicks antes que app.js abra el proyecto
      grid.addEventListener('click', e => {
        const card = e.target.closest('.recent-card');
        if (!card) return;
        const checkWrap = e.target.closest('.aegis-rc-select-wrap');
        if (checkWrap) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          batchState.selecting = true;
          toggleCardSelection(card);
          return;
        }
        if (batchState.selecting && !e.target.closest('.rc-more-btn')) {
          e.preventDefault();
          e.stopPropagation();
          if (typeof e.stopImmediatePropagation === 'function') e.stopImmediatePropagation();
          toggleCardSelection(card);
        }
      }, true);
    }

    return bar;
  }

  function toggleCardSelection(card) {
    const cards = Array.from(document.querySelectorAll('#home-recent-grid .recent-card'));
    const idx = cards.indexOf(card);
    const path = resolveRecentCardPath(card, idx);
    if (!path) return;
    if (batchState.selected.has(path)) {
      batchState.selected.delete(path);
    } else {
      batchState.selected.add(path);
    }
    syncRecentBatchUi();
  }

  let syncingRecentUi = false;

  function syncRecentBatchUi() {
    if (syncingRecentUi) return;
    syncingRecentUi = true;
    try {
      const bar = ensureBatchBar();
      const grid = document.getElementById('home-recent-grid');
      if (!grid) return;

      const cards = Array.from(grid.querySelectorAll('.recent-card'));
      const validPaths = new Set();

      cards.forEach((card, idx) => {
        const path = resolveRecentCardPath(card, idx);
        if (path) {
          card.dataset.aegisPath = path;
          validPaths.add(path);
        }

        let wrap = card.querySelector(':scope > .aegis-rc-select-wrap');
        if (!wrap) {
          wrap = el('label', 'aegis-rc-select-wrap');
          wrap.title = 'Seleccionar proyecto';
          const chk = el('input');
          chk.type = 'checkbox';
          chk.setAttribute('aria-label', 'Seleccionar proyecto');
          const glyph = el('span', 'aegis-rc-check-glyph', '✓');
          wrap.append(chk, glyph);
          card.prepend(wrap);
        }

        const input = wrap.querySelector('input');
        const isSelected = Boolean(path && batchState.selected.has(path));
        if (input && input.checked !== isSelected) {
          input.checked = isSelected;
        }
        card.classList.toggle('is-selected', isSelected);
      });

      // Depurar selección de proyectos que ya no están renderizados tras eliminar
      if (cards.length > 0) {
        Array.from(batchState.selected).forEach(p => {
          if (!validPaths.has(p)) batchState.selected.delete(p);
        });
      }

      const selCount = batchState.selected.size;
      if (selCount > 0) batchState.selecting = true;
      grid.classList.toggle('is-selecting', batchState.selecting);

      if (bar) {
        bar.hidden = cards.length === 0;
        bar.classList.toggle('has-selection', selCount > 0);

        const toggleBtn = document.getElementById('aegis-batch-toggle');
        const selectAllBtn = document.getElementById('aegis-batch-select-all');
        const countBadge = document.getElementById('aegis-batch-count');
        const hint = document.getElementById('aegis-batch-hint');
        const removeBtn = document.getElementById('aegis-batch-remove');
        const deleteBtn = document.getElementById('aegis-batch-delete');
        const cancelBtn = document.getElementById('aegis-batch-cancel');

        if (toggleBtn) {
          toggleBtn.textContent = batchState.selecting ? 'Modo selección activo' : 'Seleccionar varios';
          toggleBtn.classList.toggle('primary', batchState.selecting);
        }
        if (selectAllBtn) {
          const allSelected = validPaths.size > 0 && Array.from(validPaths).every(p => batchState.selected.has(p));
          selectAllBtn.textContent = allSelected ? 'Deseleccionar todos' : 'Seleccionar todos';
          selectAllBtn.hidden = cards.length === 0;
        }
        if (countBadge) {
          countBadge.hidden = selCount === 0 && !batchState.selecting;
          countBadge.textContent = `${selCount} seleccionado${selCount === 1 ? '' : 's'}`;
        }
        if (hint) {
          hint.hidden = batchState.selecting || selCount > 0;
        }
        if (removeBtn) {
          removeBtn.hidden = !batchState.selecting && selCount === 0;
          removeBtn.disabled = selCount === 0;
        }
        if (deleteBtn) {
          deleteBtn.hidden = !batchState.selecting && selCount === 0;
          deleteBtn.disabled = selCount === 0;
        }
        if (cancelBtn) {
          cancelBtn.hidden = !batchState.selecting && selCount === 0;
        }
      }
    } finally {
      syncingRecentUi = false;
    }
  }

  async function postJson(url, payload) {
    if (typeof apiPost === 'function') {
      return await apiPost(url, payload);
    }
    if (typeof window.apiPost === 'function') {
      return await window.apiPost(url, payload);
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    return await res.json();
  }

  async function executeBatchRemoveRecent() {
    const filePaths = Array.from(batchState.selected);
    if (!filePaths.length) return;
    try {
      const res = await postJson('/api/file/remove-recent-batch', { paths: filePaths });
      const nextRecent = res?.recent || res?.recent_projects;
      const st = getStrataState();
      if (Array.isArray(nextRecent) && st?.ui) {
        st.ui.recentProjects = nextRecent;
      }
      const removed = res?.removed_count ?? filePaths.length;
      batchState.selected.clear();
      batchState.selecting = false;
      if (typeof window.renderHomeScreen === 'function') {
        window.renderHomeScreen();
      }
      syncRecentBatchUi();
      toast(`Se quitaron ${removed} proyecto${removed === 1 ? '' : 's'} de recientes.`);
    } catch {
      toast('No se pudieron quitar los proyectos seleccionados.');
    }
  }

  function openBatchDeleteConfirmDialog() {
    const filePaths = Array.from(batchState.selected);
    if (!filePaths.length) return;

    let dlg = document.getElementById('aegis-batch-confirm-dialog');
    if (dlg) dlg.remove();

    dlg = el('dialog', 'v8-dialog aegis-dict-modal');
    dlg.id = 'aegis-batch-confirm-dialog';

    const head = el('div', 'v8-dialog-head');
    head.append(el('strong', '', `Eliminar ${filePaths.length} proyecto${filePaths.length === 1 ? '' : 's'} del disco`));
    const closeX = el('button', 'icon-btn', '✕');
    closeX.type = 'button';
    closeX.addEventListener('click', () => dlg.close());
    head.appendChild(closeX);

    const body = el('div', 'aegis-dict-body');
    const warn = el(
      'p',
      '',
      `Se eliminarán permanentemente ${filePaths.length} archivo(s) .strata del disco. El proyecto abierto actualmente en el editor queda protegido automáticamente.`
    );
    const list = el('div', 'aegis-dict-list');
    filePaths.forEach(p => {
      const name = p.split(/[\\/]/).pop() || p;
      const row = el('div', 'aegis-dict-issue-row');
      row.append(el('strong', '', name), el('span', '', p));
      list.appendChild(row);
    });

    const footer = el('div', 's-actions');
    const cancelBtn = el('button', 'btn', 'Cancelar');
    cancelBtn.type = 'button';
    cancelBtn.addEventListener('click', () => dlg.close());

    const confirmBtn = el('button', 'btn aegis-btn-danger', 'Eliminar definitivamente');
    confirmBtn.type = 'button';
    confirmBtn.addEventListener('click', async () => {
      confirmBtn.disabled = true;
      try {
        const res = await postJson('/api/file/delete-recent-batch', { paths: filePaths });
        const nextRecent = res?.recent || res?.recent_projects;
        const st = getStrataState();
        if (Array.isArray(nextRecent) && st?.ui) {
          st.ui.recentProjects = nextRecent;
        }
        const deleted = res?.deleted_count ?? 0;
        const skippedCount = res?.skipped_count ?? 0;
        const skipped = skippedCount > 0 ? ' (el proyecto activo se conservó intacto)' : '';
        batchState.selected.clear();
        batchState.selecting = false;
        dlg.close();
        if (typeof window.renderHomeScreen === 'function') {
          window.renderHomeScreen();
        }
        syncRecentBatchUi();
        toast(`Eliminados ${deleted} proyecto${deleted === 1 ? '' : 's'} del disco${skipped}.`);
      } catch {
        confirmBtn.disabled = false;
        toast('Error al eliminar proyectos del disco.');
      }
    });

    footer.append(cancelBtn, confirmBtn);
    body.append(warn, list, footer);
    dlg.append(head, body);
    document.body.appendChild(dlg);
    dlg.showModal();
  }

  // =========================================================================
  // 5. DICCIONARIO Y CORRECTOR INTELIGENTE (SIN TITILEOS NI FALSOS POSITIVOS)
  // =========================================================================

  function loadCustomDict() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.customDict) || '{}');
      return {
        rules: Array.isArray(parsed.rules) ? parsed.rules : [],
        ignored: Array.isArray(parsed.ignored) ? parsed.ignored : [],
      };
    } catch {
      return { rules: [], ignored: [] };
    }
  }

  function saveCustomDict(data) {
    try {
      localStorage.setItem(STORAGE_KEYS.customDict, JSON.stringify(data));
    } catch { /* ignore */ }
  }

  function isLiveSpellEnabled() {
    try {
      return localStorage.getItem(STORAGE_KEYS.spellLive) !== '0';
    } catch {
      return true;
    }
  }

  function setLiveSpellEnabled(flag) {
    try {
      localStorage.setItem(STORAGE_KEYS.spellLive, flag ? '1' : '0');
    } catch { /* ignore */ }
  }

  function detectDocumentLanguage(text) {
    const sample = String(text || '').slice(0, 6000);
    const esHits = (sample.match(STOP_ES) || []).length;
    const enHits = (sample.match(STOP_EN) || []).length;
    if (enHits > esHits * 1.4 && enHits >= 5) return 'en';
    if (esHits >= 2) return 'es';
    return window.StrataI18n?.language === 'en' ? 'en' : 'es';
  }

  const serverSpellCache = (AEGIS_SHARED.serverSpellCache = AEGIS_SHARED.serverSpellCache || new Map());
  const serverVocabStats = (AEGIS_SHARED.serverVocabStats = AEGIS_SHARED.serverVocabStats || { ready: false, es: 0, en: 0 });
  const spellRetryState = { inFlight: false, queued: false, retryTimer: null, retryCount: 0 };

  function buildServerCacheKey(lang, lower) {
    return `${lang}:${lower}`;
  }

  function lookupWordSuggestion(rawWord, langHint = 'es') {
    if (!rawWord) return null;
    const lower = rawWord.toLocaleLowerCase('es');
    if (CUSTOM_IGNORE_WORDS.has(lower)) return null;
    const custom = loadCustomDict();
    if (custom.ignored.includes(lower)) return null;

    const customRule = custom.rules.find(r => r.wrong?.toLocaleLowerCase('es') === lower);
    if (customRule && customRule.right) {
      const sug = matchCase(rawWord, customRule.right);
      return {
        suggestion: sug,
        suggestions: [sug],
        rule: 'custom',
        reason: 'Diccionario personal AEGIS',
      };
    }

    if (langHint === 'es') {
      const fixedEs = ES_WORD_FIXES[lower] || ES_SPANISH_ONLY_FIXES[lower];
      if (fixedEs && fixedEs.toLocaleLowerCase('es') !== lower) {
        const primary = matchCase(rawWord, fixedEs);
        const cached = serverSpellCache.get(buildServerCacheKey(langHint, lower));
        const extra = (cached?.suggestions || []).map(s => matchCase(rawWord, s));
        const merged = [primary, ...extra.filter(x => x.toLowerCase() !== primary.toLowerCase())].slice(0, 4);
        return {
          suggestion: primary,
          suggestions: merged,
          rule: 'accent-or-es',
          reason: 'Ortografía y acentuación ES',
        };
      }

      // Regla morfológica segura en español para -cion / -sion sin tilde (singular >= 5 letras)
      if (lower.length >= 5 && !SUFFIX_EXCEPTIONS.has(lower) && /^[a-záéíóúüñ]+$/.test(lower)) {
        if (lower.endsWith('cion')) {
          const fixed = matchCase(rawWord, lower.slice(0, -4) + 'ción');
          return {
            suggestion: fixed,
            suggestions: [fixed],
            rule: 'suffix-cion',
            reason: 'Tilde obligatoria en -ción',
          };
        }
        if (lower.endsWith('sion') && !lower.endsWith('ssion')) {
          const fixed = matchCase(rawWord, lower.slice(0, -4) + 'sión');
          return {
            suggestion: fixed,
            suggestions: [fixed],
            rule: 'suffix-sion',
            reason: 'Tilde obligatoria en -sión',
          };
        }
        if (lower.endsWith('logia') && lower.length >= 6) {
          const fixed = matchCase(rawWord, lower.slice(0, -5) + 'logía');
          return {
            suggestion: fixed,
            suggestions: [fixed],
            rule: 'suffix-logia',
            reason: 'Tilde en hiato -logía',
          };
        }
        if (lower.endsWith('grafia') && lower.length >= 7) {
          const fixed = matchCase(rawWord, lower.slice(0, -6) + 'grafía');
          return {
            suggestion: fixed,
            suggestions: [fixed],
            rule: 'suffix-grafia',
            reason: 'Tilde en hiato -grafía',
          };
        }
      }
    }

    const fixedEn = EN_WORD_FIXES[lower];
    if (fixedEn && fixedEn.toLowerCase() !== lower) {
      const sug = matchCase(rawWord, fixedEn);
      return {
        suggestion: sug,
        suggestions: [sug],
        rule: 'en-spell',
        reason: 'Ortografía EN',
      };
    }

    const cached = serverSpellCache.get(buildServerCacheKey(langHint, lower));
    if (cached && Array.isArray(cached.suggestions) && cached.suggestions.length > 0) {
      const mapped = [];
      for (const s of cached.suggestions) {
        const c = matchCase(rawWord, s);
        if (c && !mapped.includes(c)) mapped.push(c);
      }
      if (mapped.length > 0) {
        return {
          suggestion: mapped[0],
          suggestions: mapped,
          rule: cached.rule || 'hunspell',
          reason: cached.reason || (langHint === 'es' ? 'Diccionario ES (Hunspell)' : 'Dictionary EN (Hunspell)'),
        };
      }
    }

    return null;
  }

  function scanTextIssues(text, langHint) {
    if (!text) return [];
    const results = [];
    const wordRegex = /(?<![\p{L}\p{N}_])[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,}(?![\p{L}\p{N}_])/gu;
    let m;
    while ((m = wordRegex.exec(text)) !== null) {
      const hit = lookupWordSuggestion(m[0], langHint);
      if (hit) {
        results.push({
          start: m.index,
          end: m.index + m[0].length,
          word: m[0],
          suggestion: hit.suggestion,
          suggestions: hit.suggestions || [hit.suggestion],
          rule: hit.rule,
          reason: hit.reason,
        });
      }
    }

    // Palabra duplicada adyacente ("el el", "de de", "que que")
    const dupRegex = /(?<![\p{L}\p{N}_])([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,})\s+\1(?![\p{L}\p{N}_])/giu;
    while ((m = dupRegex.exec(text)) !== null) {
      const overlap = results.some(r => m.index < r.end && m.index + m[0].length > r.start);
      if (!overlap) {
        results.push({
          start: m.index,
          end: m.index + m[0].length,
          word: m[0],
          suggestion: m[1],
          suggestions: [m[1]],
          rule: 'duplicate',
          reason: 'Palabra repetida',
        });
      }
    }

    results.sort((a, b) => a.start - b.start);
    return results;
  }

  function getEditableRoots() {
    const seen = new Set();
    const roots = [];
    const addRoot = node => {
      if (node && !seen.has(node)) {
        seen.add(node);
        roots.push(node);
      }
    };
    if (window.StrataV8 && typeof window.StrataV8.editors === 'function') {
      try {
        (window.StrataV8.editors() || []).forEach(addRoot);
      } catch { /* ignore */ }
    }
    document.querySelectorAll('.page-editor[contenteditable], .rich-editor[contenteditable], #parallel-editor[contenteditable]').forEach(addRoot);
    return roots;
  }

  function unwrapSpellSpan(span) {
    const parent = span.parentNode;
    if (!parent) return;
    while (span.firstChild) {
      parent.insertBefore(span.firstChild, span);
    }
    parent.removeChild(span);
    parent.normalize();
  }

  function updateSpellBadges(count) {
    const navBtn = document.getElementById('aegis-dict-trigger');
    const navBadge = document.getElementById('aegis-dict-badge');
    const hudBtn = document.getElementById('aegis-hud-spell-btn');

    if (navBadge) navBadge.textContent = String(count);
    if (navBtn) navBtn.classList.toggle('has-issues', count > 0);
    if (hudBtn) {
      hudBtn.classList.toggle('has-issues', count > 0);
      hudBtn.textContent = count > 0
        ? `⚠ ${count} sugerencia${count === 1 ? '' : 's'} ortográfica${count === 1 ? '' : 's'}`
        : '✓ Ortografía limpia';
    }
  }

  function collectTextNodes(root, skipNode) {
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (node === skipNode) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (p.closest('.aegis-spell-issue, code, pre, script, style, .layer-tag')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let current;
    while ((current = walker.nextNode()) !== null) {
      nodes.push(current);
    }
    return nodes;
  }

  function applyHighlightsToEditor(editor) {
    if (!editor || !editor.isConnected) return 0;

    if (!isLiveSpellEnabled()) {
      editor.querySelectorAll('.aegis-spell-issue').forEach(unwrapSpellSpan);
      return 0;
    }

    const langHint = detectDocumentLanguage(editor.innerText || '');

    // Limpiar spans que ya no tengan error (p.ej. al ignorar o corregir externamente)
    editor.querySelectorAll('.aegis-spell-issue').forEach(span => {
      const txt = span.textContent || '';
      if (span.dataset.rule === 'duplicate') {
        const dup = /^\b([A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{2,})\s+\1\b$/i.exec(txt.trim());
        if (!dup) unwrapSpellSpan(span);
        return;
      }
      const check = lookupWordSuggestion(txt.trim(), langHint);
      if (!check) unwrapSpellSpan(span);
    });

    // No mutar el nodo exacto donde está escribiendo el usuario para evitar saltos de cursor
    const sel = document.getSelection();
    const activeCaretNode = (document.activeElement === editor && sel && sel.rangeCount > 0)
      ? sel.anchorNode
      : null;

    const textNodes = collectTextNodes(editor, activeCaretNode);
    for (const node of textNodes) {
      const text = node.nodeValue || '';
      const issues = scanTextIssues(text, langHint);
      if (!issues.length) continue;

      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const issue of issues) {
        if (issue.start > cursor) {
          frag.appendChild(document.createTextNode(text.slice(cursor, issue.start)));
        }
        const mark = el('span', 'aegis-spell-issue', issue.word);
        mark.dataset.word = issue.word;
        mark.dataset.suggestion = issue.suggestion;
        mark.dataset.suggestions = (issue.suggestions || [issue.suggestion]).join(',');
        mark.dataset.rule = issue.rule;
        mark.title = `${issue.reason} → ${issue.suggestion}`;
        frag.appendChild(mark);
        cursor = issue.end;
      }
      if (cursor < text.length) {
        frag.appendChild(document.createTextNode(text.slice(cursor)));
      }
      node.parentNode?.replaceChild(frag, node);
    }

    return editor.querySelectorAll('.aegis-spell-issue').length;
  }

  function queueBackendSpellScan(roots, langHint) {
    if (!roots || !roots.length || typeof fetch !== 'function') return;
    if (!window.location || window.location.protocol === 'file:') return;

    const custom = loadCustomDict();
    const pendingSet = new Set();
    const tokenRegex = /(?<![\p{L}\p{N}_])[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{3,}(?![\p{L}\p{N}_])/gu;
    for (const ed of roots) {
      const text = ed?.innerText || '';
      let m;
      while ((m = tokenRegex.exec(text)) !== null) {
        const raw = m[0];
        if (!/[a-záéíóúüñ]/.test(raw)) continue;
        const low = raw.toLocaleLowerCase('es');
        if (CUSTOM_IGNORE_WORDS.has(low) || custom.ignored.includes(low)) continue;
        const cKey = buildServerCacheKey(langHint, low);
        if (serverSpellCache.has(cKey)) continue;
        pendingSet.add(raw);
        if (pendingSet.size >= 400) break;
      }
      if (pendingSet.size >= 400) break;
    }

    if (!pendingSet.size) return;
    if (spellRetryState.inFlight) {
      spellRetryState.queued = true;
      return;
    }

    spellRetryState.inFlight = true;
    const batch = Array.from(pendingSet);

    fetch('/api/spellcheck', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        words: batch,
        lang: langHint,
        ignored: custom.ignored || [],
        wait: spellRetryState.retryCount > 0,
      }),
    })
      .then(resp => (resp.ok ? resp.json() : null))
      .then(data => {
        if (!data || !data.ok) return;
        const stats = data.stats || data.vocab_stats || {};
        serverVocabStats.ready = Boolean(data.ready);
        serverVocabStats.es = Number(stats.es_words || 0);
        serverVocabStats.en = Number(stats.en_words || 0);

        if (!data.ready) {
          if (spellRetryState.retryCount < 10 && !spellRetryState.retryTimer) {
            spellRetryState.retryCount += 1;
            spellRetryState.retryTimer = setTimeout(() => {
              spellRetryState.retryTimer = null;
              refreshAllSpellHighlights(false);
            }, 700);
          }
          return;
        }

        spellRetryState.retryCount = 0;
        const issues = data.issues || {};
        let foundAnyNew = false;
        batch.forEach(tok => {
          const low = tok.toLocaleLowerCase('es');
          const cKey = buildServerCacheKey(langHint, low);
          const hit = issues[low] || issues[tok];
          if (hit && Array.isArray(hit.suggestions) && hit.suggestions.length > 0) {
            serverSpellCache.set(cKey, {
              suggestions: hit.suggestions,
              rule: hit.rule || 'hunspell',
              reason: hit.reason || (langHint === 'es' ? 'Diccionario ES (Hunspell)' : 'Dictionary EN (Hunspell)'),
            });
            foundAnyNew = true;
          } else {
            serverSpellCache.set(cKey, null);
          }
        });

        refreshAllSpellHighlights(true);
        const modal = document.getElementById('aegis-dict-modal');
        if (modal && modal.open) {
          renderDictModalContent(modal);
        } else if (foundAnyNew) {
          scheduleHudRefresh();
        }
      })
      .catch(() => { /* fallback sin servidor */ })
      .finally(() => {
        spellRetryState.inFlight = false;
        if (spellRetryState.queued) {
          spellRetryState.queued = false;
          queueBackendSpellScan(getEditableRoots(), langHint);
        }
      });
  }

  function refreshAllSpellHighlights(skipBackend = false) {
    const roots = getEditableRoots();
    let total = 0;
    roots.forEach(ed => {
      total += applyHighlightsToEditor(ed);
    });
    updateSpellBadges(total);
    scheduleHudRefresh();
    if (!skipBackend && isLiveSpellEnabled() && roots.length > 0) {
      const sample = roots.map(r => r.innerText || '').join('\n');
      queueBackendSpellScan(roots, detectDocumentLanguage(sample));
    }
    return total;
  }

  const scheduleSpellCheck = debounce(refreshAllSpellHighlights, 360);

  function replaceIssueSpan(editor, issueEl, rawWord, replacement) {
    if (issueEl && issueEl.isConnected) {
      const txt = document.createTextNode(replacement);
      issueEl.parentNode?.replaceChild(txt, issueEl);
      txt.parentNode?.normalize();
    } else if (editor && rawWord) {
      const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${rawWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'gu');
      const nodes = collectTextNodes(editor, null);
      for (const node of nodes) {
        if (regex.test(node.nodeValue || '')) {
          node.nodeValue = (node.nodeValue || '').replace(regex, m => matchCase(m, replacement));
          break;
        }
      }
    }
    if (editor) {
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (typeof window.syncDOMPagesToState === 'function') {
      window.syncDOMPagesToState();
    }
    if (typeof window.scheduleProjectSave === 'function') {
      window.scheduleProjectSave();
    }
    refreshAllSpellHighlights();
    scheduleHudRefresh();
  }

  function collectAllManuscriptIssues() {
    const roots = getEditableRoots();
    const collected = [];
    const seenKeys = new Set();

    roots.forEach((editor, edIdx) => {
      const fullText = editor.innerText || '';
      const lang = detectDocumentLanguage(fullText);
      const issues = scanTextIssues(fullText, lang);
      issues.forEach(issue => {
        const snippetStart = Math.max(0, issue.start - 22);
        const snippetEnd = Math.min(fullText.length, issue.end + 22);
        const snippet = fullText.slice(snippetStart, snippetEnd).replace(/\s+/g, ' ').trim();
        const key = `${edIdx}:${issue.word.toLowerCase()}->${issue.suggestion.toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          collected.push({
            editor,
            editorIndex: edIdx,
            word: issue.word,
            suggestion: issue.suggestion,
            suggestions: issue.suggestions || [issue.suggestion],
            rule: issue.rule,
            reason: issue.reason,
            snippet,
          });
        }
      });
    });

    return {
      issues: collected,
      lang: detectDocumentLanguage(roots.map(r => r.innerText || '').join('\n')),
      builtInCount: Object.keys(ES_WORD_FIXES).length + Object.keys(ES_SPANISH_ONLY_FIXES).length + Object.keys(EN_WORD_FIXES).length,
      serverStats: { ...serverVocabStats },
    };
  }

  function applySafeCorrectionInEditor(editor, word, suggestion) {
    if (!editor) return false;
    let changed = false;

    editor.querySelectorAll('.aegis-spell-issue').forEach(span => {
      if ((span.textContent || '').trim() === word || span.dataset.word === word) {
        const rep = matchCase(span.textContent || word, suggestion);
        span.replaceWith(document.createTextNode(rep));
        changed = true;
      }
    });

    if (!changed) {
      const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'gu');
      const nodes = collectTextNodes(editor, null);
      for (const node of nodes) {
        if (regex.test(node.nodeValue || '')) {
          node.nodeValue = (node.nodeValue || '').replace(regex, m => matchCase(m, suggestion));
          changed = true;
        }
      }
    }

    if (changed) {
      editor.normalize();
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return changed;
  }

  let activeDictModalTab = 'review';

  function renderDictModalContent(dlg) {
    const body = dlg.querySelector('.aegis-dict-body');
    if (!body) return;
    body.replaceChildren();

    const custom = loadCustomDict();
    const scan = collectAllManuscriptIssues();

    const tabs = el('div', 'aegis-dict-tabs');
    [
      { id: 'review', label: `Revisión del manuscrito (${scan.issues.length})` },
      { id: 'custom', label: `Diccionario personal (${custom.rules.length})` },
    ].forEach(t => {
      const btn = el('button', `aegis-dict-tab${activeDictModalTab === t.id ? ' active' : ''}`, t.label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeDictModalTab = t.id;
        renderDictModalContent(dlg);
      });
      tabs.appendChild(btn);
    });
    body.appendChild(tabs);

    if (activeDictModalTab === 'review') {
      const summary = el('div', 'aegis-dict-summary');
      const totalDictK = serverVocabStats.ready
        ? `${Math.round((serverVocabStats.es + serverVocabStats.en) / 1000)}k+ ES/EN`
        : `${scan.builtInCount + custom.rules.length}+ reglas`;
      const stats = [
        { val: String(scan.issues.length), lbl: 'Sugerencias detectadas' },
        { val: scan.lang === 'es' ? 'Español (ES)' : 'English (EN)', lbl: 'Idioma dominante' },
        { val: totalDictK, lbl: 'Léxico Hunspell activo' },
      ];
      stats.forEach(s => {
        const card = el('div', 'aegis-dict-stat');
        card.append(el('strong', '', s.val), el('span', '', s.lbl));
        summary.appendChild(card);
      });
      body.appendChild(summary);

      const toolbar = el('div', 's-actions');
      const applyAllBtn = el('button', 'btn primary', 'Aplicar todas las sugerencias');
      applyAllBtn.type = 'button';
      applyAllBtn.disabled = scan.issues.length === 0;
      applyAllBtn.addEventListener('click', () => {
        let fixed = 0;
        scan.issues.forEach(item => {
          if (applySafeCorrectionInEditor(item.editor, item.word, item.suggestion)) fixed += 1;
        });
        window.syncDOMPagesToState?.();
        window.scheduleProjectSave?.();
        refreshAllSpellHighlights();
        renderDictModalContent(dlg);
        toast(`Se aplicaron ${fixed} correcciones en el manuscrito.`);
      });

      const rescanBtn = el('button', 'btn', 'Volver a analizar');
      rescanBtn.type = 'button';
      rescanBtn.addEventListener('click', () => {
        refreshAllSpellHighlights(false);
        renderDictModalContent(dlg);
      });
      toolbar.append(applyAllBtn, rescanBtn);
      body.appendChild(toolbar);

      const list = el('div', 'aegis-dict-list');
      if (!scan.issues.length) {
        const okRow = el('div', 'aegis-dict-issue-row');
        okRow.append(el('strong', '', 'Sin errores detectados'), el('span', '', 'Todo el documento analizado cumple con las reglas activas.'));
        list.appendChild(okRow);
      } else {
        scan.issues.forEach(item => {
          const row = el('div', 'aegis-dict-issue-row');
          const info = el('div');
          const header = el('div');
          header.append(
            el('strong', '', `${item.word} → ${item.suggestion}`),
            el('small', '', `  (${item.reason})`)
          );
          const ctx = el('div', '', `“…${item.snippet}…”`);
          info.append(header, ctx);

          const actions = el('div', 's-actions');
          const sugs = Array.isArray(item.suggestions) && item.suggestions.length
            ? item.suggestions.slice(0, 3)
            : [item.suggestion];
          sugs.forEach((opt, idx) => {
            const fixBtn = el('button', idx === 0 ? 'btn primary' : 'btn', idx === 0 ? `Corregir: ${opt}` : opt);
            fixBtn.type = 'button';
            fixBtn.addEventListener('click', () => {
              applySafeCorrectionInEditor(item.editor, item.word, opt);
              window.syncDOMPagesToState?.();
              window.scheduleProjectSave?.();
              refreshAllSpellHighlights();
              renderDictModalContent(dlg);
            });
            actions.appendChild(fixBtn);
          });

          const ignBtn = el('button', 'btn', 'Ignorar');
          ignBtn.type = 'button';
          ignBtn.addEventListener('click', () => {
            const d = loadCustomDict();
            const key = item.word.toLocaleLowerCase('es');
            if (!d.ignored.includes(key)) d.ignored.push(key);
            saveCustomDict(d);
            refreshAllSpellHighlights();
            renderDictModalContent(dlg);
          });

          actions.appendChild(ignBtn);
          row.append(info, actions);
          list.appendChild(row);
        });
      }
      body.appendChild(list);
      return;
    }

    // Tab: Diccionario personal & Ignorados
    const formRow = el('div', 's-row');
    const wrongInput = el('input', 's-input');
    wrongInput.placeholder = 'Palabra incorrecta o abreviatura (ej: qeu)';
    const rightInput = el('input', 's-input');
    rightInput.placeholder = 'Corrección deseada (ej: que)';
    const addBtn = el('button', 'btn primary', 'Agregar regla');
    addBtn.type = 'button';
    addBtn.addEventListener('click', () => {
      const wrong = wrongInput.value.trim();
      const right = rightInput.value.trim();
      if (!wrong || !right) {
        toast('Completa la palabra incorrecta y su corrección.');
        return;
      }
      const d = loadCustomDict();
      d.rules = d.rules.filter(r => r.wrong.toLocaleLowerCase('es') !== wrong.toLocaleLowerCase('es'));
      d.rules.unshift({ wrong, right });
      saveCustomDict(d);
      refreshAllSpellHighlights();
      renderDictModalContent(dlg);
      toast(`Regla guardada: ${wrong} → ${right}`);
    });
    formRow.append(wrongInput, rightInput, addBtn);
    body.appendChild(formRow);

    const rulesList = el('div', 'aegis-dict-list');
    if (!custom.rules.length) {
      const empty = el('div', 'aegis-dict-issue-row');
      empty.append(el('span', '', 'Aún no agregaste reemplazos personalizados.'));
      rulesList.appendChild(empty);
    } else {
      custom.rules.forEach(rule => {
        const row = el('div', 'aegis-dict-issue-row');
        row.append(el('strong', '', `${rule.wrong} → ${rule.right}`));
        const del = el('button', 'btn aegis-btn-danger', 'Quitar');
        del.type = 'button';
        del.addEventListener('click', () => {
          const d = loadCustomDict();
          d.rules = d.rules.filter(r => r.wrong !== rule.wrong);
          saveCustomDict(d);
          refreshAllSpellHighlights();
          renderDictModalContent(dlg);
        });
        row.appendChild(del);
        rulesList.appendChild(row);
      });
    }
    body.appendChild(rulesList);

    const ignTitle = el('h4', '', `Palabras ignoradas (${custom.ignored.length})`);
    body.appendChild(ignTitle);
    const chips = el('div', 'aegis-dict-chips');
    custom.ignored.forEach(w => {
      const chip = el('span', 'aegis-dict-chip', w);
      const rm = el('button', '', '×');
      rm.type = 'button';
      rm.title = `Volver a revisar "${w}"`;
      rm.addEventListener('click', () => {
        const d = loadCustomDict();
        d.ignored = d.ignored.filter(x => x !== w);
        saveCustomDict(d);
        refreshAllSpellHighlights();
        renderDictModalContent(dlg);
      });
      chip.appendChild(rm);
      chips.appendChild(chip);
    });
    body.appendChild(chips);
  }

  window.StrataSmartDictionary = {
    suggest(word, langHint = 'es') {
      const hit = lookupWordSuggestion(word, langHint);
      if (hit?.suggestions && Array.isArray(hit.suggestions)) return hit.suggestions;
      return hit?.suggestion ? [hit.suggestion] : [];
    },

    addWord(word) {
      const clean = String(word || '').trim().toLocaleLowerCase('es');
      if (!clean) return;
      CUSTOM_IGNORE_WORDS.add(clean);
      const d = loadCustomDict();
      if (!d.ignored.includes(clean)) {
        d.ignored.push(clean);
        saveCustomDict(d);
      }
      refreshAllSpellHighlights();
      scheduleHudRefresh();
    },

    applyHighlights(editor) {
      const count = applyHighlightsToEditor(editor);
      let total = count;
      getEditableRoots().forEach(ed => {
        if (ed !== editor) total += ed.querySelectorAll('.aegis-spell-issue').length;
      });
      updateSpellBadges(total);
      scheduleHudRefresh();
      return count;
    },

    getContextMenuItems(word, editor, clicked) {
      const issueEl = clicked?.closest?.('.aegis-spell-issue') || null;
      const targetWord = (issueEl?.dataset?.word || word || '').trim();
      if (!targetWord) return [];

      const langHint = detectDocumentLanguage(editor?.innerText || '');
      let suggestion = issueEl?.dataset?.suggestion;
      let rule = issueEl?.dataset?.rule || '';

      if (suggestion === undefined) {
        const hit = lookupWordSuggestion(targetWord, langHint);
        if (!hit) return [];
        suggestion = hit.suggestion;
        rule = hit.rule;
      }

      const items = [
        {
          label: rule === 'duplicate'
            ? `Eliminar repetición ("${suggestion}")`
            : `Corregir a "${suggestion}"`,
          icon: 'check',
          action: () => replaceIssueSpan(editor, issueEl, targetWord, suggestion),
        },
        {
          label: `Ignorar siempre "${targetWord}"`,
          action: () => {
            const d = loadCustomDict();
            const key = targetWord.toLocaleLowerCase('es');
            if (!d.ignored.includes(key)) d.ignored.push(key);
            saveCustomDict(d);
            refreshAllSpellHighlights();
          },
        },
        { sep: true },
      ];
      return items;
    },

    openModal() {
      let dlg = document.getElementById('aegis-dict-modal');
      if (!dlg) {
        dlg = el('dialog', 'v8-dialog aegis-dict-modal');
        dlg.id = 'aegis-dict-modal';

        const head = el('div', 'v8-dialog-head');
        head.append(el('strong', '', 'Corrector Ortográfico y Diccionario AEGIS'));
        const closeBtn = el('button', 'icon-btn', '✕');
        closeBtn.type = 'button';
        closeBtn.addEventListener('click', () => dlg.close());
        head.appendChild(closeBtn);

        const body = el('div', 'aegis-dict-body');
        dlg.append(head, body);
        document.body.appendChild(dlg);
      }

      renderDictModalContent(dlg);
      if (typeof dlg.showModal === 'function' && !dlg.open) {
        dlg.showModal();
      }
    },

    refreshAll: refreshAllSpellHighlights,
    lookupSuggestion: lookupWordSuggestion,
    countBuiltInRules: () => Object.keys(ES_WORD_FIXES).length + Object.keys(ES_SPANISH_ONLY_FIXES).length + Object.keys(EN_WORD_FIXES).length,
  };

  // =========================================================================
  // 6. PANEL DE AJUSTES REDISEÑADO Y FUSIÓN AEGIS
  // =========================================================================

  function activateSettingsTab(tabId) {
    const modal = document.getElementById('modal-settings');
    if (!modal) return;
    modal.querySelectorAll('.settings-nav .snav[data-tab]').forEach(btn => {
      const match = btn.dataset.tab === tabId;
      btn.classList.toggle('active', match);
    });
    modal.querySelectorAll('.settings-body .stab[data-tab]').forEach(sec => {
      const match = sec.dataset.tab === tabId;
      sec.classList.toggle('active', match);
      sec.hidden = false;
    });
  }

  function enhanceSettingsModal() {
    const modal = document.getElementById('modal-settings');
    if (!modal) return;

    const nav = modal.querySelector('.settings-nav');
    const body = modal.querySelector('.settings-body');
    if (!nav || !body) return;

    // Quitar cualquier switcher suelto antiguo que choque con modal-close
    body.querySelectorAll(':scope > .language-switch').forEach(node => {
      node.hidden = true;
    });

    if (!nav.querySelector('.snav[data-tab="aegis-fusion"]')) {
      const fusionBtn = el('button', 'snav', 'Fusión AEGIS & UI');
      fusionBtn.type = 'button';
      fusionBtn.dataset.tab = 'aegis-fusion';
      const titleNode = nav.querySelector('.settings-nav-title');
      if (titleNode && titleNode.nextSibling) {
        nav.insertBefore(fusionBtn, titleNode.nextSibling);
      } else {
        nav.prepend(fusionBtn);
      }
    }

    if (!document.getElementById('btn-open-aegis-settings-modal')) {
      const globalBtn = el('button', 'snav aegis-settings-nav-btn', 'Configuración AEGIS ↗');
      globalBtn.type = 'button';
      globalBtn.id = 'btn-open-aegis-settings-modal';
      globalBtn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        window.__aegisOpenSettings();
      });
      nav.appendChild(globalBtn);
    }

    if (!body.querySelector('.stab[data-tab="aegis-fusion"]')) {
      const sec = el('section', 'stab');
      sec.dataset.tab = 'aegis-fusion';

      const heading = el('h2', '', 'Fusión AEGIS & Modo Creativo de Strata');

      const banner = el('div', 'aegis-fusion-banner');
      const bannerText = el('div');
      bannerText.append(
        el('strong', '', 'Tema, cuenta y preferencias globales unificadas'),
        el('div', '', 'Los colores, seguridad y perfil viven en la configuración central de AEGIS.')
      );
      const openAegisBtn = el('button', 'btn primary', 'Abrir Configuración AEGIS ↗');
      openAegisBtn.type = 'button';
      openAegisBtn.addEventListener('click', () => window.__aegisOpenSettings());
      banner.append(bannerText, openAegisBtn);

      const modeSubTitle = el('h3', '', 'Estilo visual del espacio de trabajo');
      const cardsGrid = el('div', 'aegis-mode-cards-grid');
      UI_MODE_META.forEach(m => {
        const card = el('button', 'aegis-mode-card');
        card.type = 'button';
        card.dataset.uiMode = m.id;
        card.append(el('strong', '', m.title), el('small', '', m.desc));
        card.addEventListener('click', () => setStrataUiMode(m.id, false));
        cardsGrid.appendChild(card);
      });

      const langRow = el('div', 's-row');
      const langLabel = el('span', '', 'Idioma de la interfaz');
      const langSelect = el('select', 's-select');
      langSelect.id = 'aegis-fusion-lang-select';
      langSelect.id = 'aegis-fusion-lang-select';
      [
        ['es', 'Español (LATAM / ES)'],
        ['en', 'English (US)'],
      ].forEach(([val, lbl]) => {
        const opt = el('option', '', lbl);
        opt.value = val;
        langSelect.appendChild(opt);
      });
      const curLang = window.StrataI18n?.language || window.state?.config?.language || localStorage.getItem('strata_language') || 'es';
      langSelect.value = curLang === 'en' ? 'en' : 'es';
      langSelect.addEventListener('change', () => {
        const nextLang = langSelect.value === 'en' ? 'en' : 'es';
        try {
          if (typeof state !== 'undefined' && state?.config) {
            state.config.language = nextLang;
          }
          localStorage.setItem('strata_language', nextLang);
        } catch (_) {}
        if (window.StrataI18n && typeof window.StrataI18n.setLanguage === 'function') {
          window.StrataI18n.setLanguage(nextLang);
        } else {
          window.dispatchEvent(new CustomEvent('strata:language', { detail: { language: nextLang } }));
        }
        if (typeof window.__aegisSyncTranslations === 'function') {
          window.__aegisSyncTranslations(nextLang);
        }
        toast(nextLang === 'en' ? 'Interface language switched to English' : 'Idioma cambiado a Español');
      });
      langRow.append(langLabel, langSelect);

      const spellRow = el('div', 's-row');
      const spellLeft = el('div');
      spellLeft.append(
        el('strong', '', 'Corrector y Diccionario Inteligente AEGIS'),
        el('div', '', `${window.StrataSmartDictionary.countBuiltInRules()}+ reglas activas para español, inglés y palabras repetidas.`)
      );
      const spellActions = el('div', 's-actions');
      const toggleLive = el('input');
      toggleLive.type = 'checkbox';
      toggleLive.checked = isLiveSpellEnabled();
      toggleLive.title = 'Subrayado ortográfico en tiempo real';
      toggleLive.addEventListener('change', () => {
        setLiveSpellEnabled(toggleLive.checked);
        refreshAllSpellHighlights();
      });
      const liveLbl = el('label', '');
      liveLbl.style.display = 'inline-flex';
      liveLbl.style.alignItems = 'center';
      liveLbl.style.gap = '6px';
      liveLbl.append(toggleLive, el('span', '', 'Subrayado en vivo'));

      const openDictBtn = el('button', 'btn', 'Abrir diccionario…');
      openDictBtn.type = 'button';
      openDictBtn.addEventListener('click', () => {
        modal.classList.remove('open');
        if (typeof modal.close === 'function' && modal.open) modal.close();
        window.StrataSmartDictionary.openModal();
      });

      spellActions.append(liveLbl, openDictBtn);
      spellRow.append(spellLeft, spellActions);

      sec.append(heading, banner, modeSubTitle, cardsGrid, langRow, spellRow);
      body.prepend(sec);
    }

    if (!nav.dataset.aegisTabBound) {
      nav.dataset.aegisTabBound = 'true';
      nav.addEventListener('click', e => {
        const btn = e.target.closest('.snav[data-tab]');
        if (!btn) return;
        activateSettingsTab(btn.dataset.tab);
      });
    }

    // Si la pestaña activa estaba ocultada por ser de apariencia local, mostrar Fusión AEGIS
    const syncInitialTab = () => {
      const activeNav = nav.querySelector('.snav.active');
      const activeTabId = activeNav?.dataset?.tab || '';
      if (!activeTabId || activeTabId === 'appearance' || activeTabId === 'personalization') {
        activateSettingsTab('aegis-fusion');
      }
      const langSel = document.getElementById('aegis-fusion-lang-select');
      if (langSel && window.StrataI18n?.language) {
        langSel.value = window.StrataI18n.language === 'en' ? 'en' : 'es';
      }
      syncUiModeIndicators();
    };

    const btnSettings = document.getElementById('btn-settings');
    if (btnSettings && !btnSettings.dataset.aegisSettingsBound) {
      btnSettings.dataset.aegisSettingsBound = 'true';
      btnSettings.hidden = true;
      btnSettings.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.__aegisOpenSettings();
      }, true);
    }

    syncInitialTab();
  }

  // =========================================================================
  // 7. ANTI-TITILEO EN SCROLL / RESIZE & OBSERVADORES SEGUROS
  // =========================================================================

  function bindPerformanceGuards() {
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      document.body.classList.add('aegis-resizing');
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        document.body.classList.remove('aegis-resizing');
      }, 170);
    }, { passive: true });

    let scrollTimer = null;
    const onScrollPause = () => {
      document.body.classList.add('aegis-scrolling');
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        document.body.classList.remove('aegis-scrolling');
      }, 150);
    };
    const editorScroll = document.getElementById('editor-scroll');
    if (editorScroll) editorScroll.addEventListener('scroll', onScrollPause, { passive: true });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && document.body.classList.contains('atelier-drawer-open')) {
        activeDrawerTab = null;
        document.body.classList.remove('atelier-drawer-open');
        syncUiModeIndicators();
      }
    });

    document.addEventListener('input', e => {
      if (e.target.closest?.('.page-editor, .rich-editor, #parallel-editor')) {
        scheduleHudRefresh();
      }
    });
  }

  function wrapStrataRenderHooks() {
    if (typeof window.renderHomeScreen === 'function' && !window.renderHomeScreen.__aegisWrapped) {
      const origHome = window.renderHomeScreen;
      const wrappedHome = function (...args) {
        const res = origHome.apply(this, args);
        requestAnimationFrame(() => {
          syncRecentBatchUi();
          syncBridgeSessionMeta();
        });
        return res;
      };
      wrappedHome.__aegisWrapped = true;
      window.renderHomeScreen = wrappedHome;
    }

    if (typeof window.renderAll === 'function' && !window.renderAll.__aegisWrapped) {
      const origAll = window.renderAll;
      const wrappedAll = function (...args) {
        const res = origAll.apply(this, args);
        requestAnimationFrame(() => {
          if (typeof AEGIS_SHARED.syncRibbon === 'function') AEGIS_SHARED.syncRibbon();
          refreshAtelierHud();
          syncBridgeSessionMeta();
          scheduleSpellCheck();
        });
        return res;
      };
      wrappedAll.__aegisWrapped = true;
      window.renderAll = wrappedAll;
    }

    if (typeof window.updateDirtyIndicator === 'function' && !window.updateDirtyIndicator.__aegisWrapped) {
      const origDirty = window.updateDirtyIndicator;
      const wrappedDirty = function (...args) {
        const res = origDirty.apply(this, args);
        syncBridgeSessionMeta();
        return res;
      };
      wrappedDirty.__aegisWrapped = true;
      window.updateDirtyIndicator = wrappedDirty;
    }

    const docTitleInput = document.getElementById('doc-title');
    if (docTitleInput && !docTitleInput.dataset.aegisTitleBound) {
      docTitleInput.dataset.aegisTitleBound = '1';
      docTitleInput.addEventListener('input', () => syncBridgeSessionMeta());
      docTitleInput.addEventListener('change', () => syncBridgeSessionMeta());
      docTitleInput.addEventListener('blur', () => syncBridgeSessionMeta());
    }

    const recentGrid = document.getElementById('home-recent-grid');
    if (recentGrid && !recentGrid.dataset.aegisObs) {
      recentGrid.dataset.aegisObs = 'true';
      let queued = false;
      const observer = new MutationObserver(() => {
        if (syncingRecentUi || queued) return;
        const needsWork = Array.from(recentGrid.querySelectorAll('.recent-card'))
          .some(c => !c.querySelector(':scope > .aegis-rc-select-wrap'));
        if (!needsWork) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          syncRecentBatchUi();
        });
      });
      observer.observe(recentGrid, { childList: true });
    }
  }

  // =========================================================================
  // 8. INICIALIZACIÓN DETERMINISTA
  // =========================================================================

  AEGIS_SHARED.detectDocumentLanguage = detectDocumentLanguage;
  AEGIS_SHARED.lookupWordSuggestion = lookupWordSuggestion;
  AEGIS_SHARED.collectTextNodes = collectTextNodes;
  AEGIS_SHARED.refreshAllSpellHighlights = refreshAllSpellHighlights;
  AEGIS_SHARED.scheduleHudRefresh = scheduleHudRefresh;

  function init() {
    syncEmbeddedFlag();
    applyAnimationsMode(getSavedAnimationsMode());
    applyTheme(window.strataDesktop?.aegisTheme || localStorage.getItem(STORAGE_KEYS.theme) || 'theme-obsidian');
    setStrataUiMode(currentUiMode, true);

    enhanceTitlebar();
    mountAtelierWorkspace();
    ensureBatchBar();
    enhanceSettingsModal();
    bindPerformanceGuards();
    wrapStrataRenderHooks();

    syncRecentBatchUi();
    refreshAtelierHud();
    setTimeout(() => {
      wrapStrataRenderHooks();
      syncRecentBatchUi();
      refreshAllSpellHighlights();
    }, 260);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();


/* ==========================================================================
   AEGIS STRATA OVERHAUL v2 CONTROLLER
   - Icon-only File menu + Single-gear Topbar
   - Expanded 5-Popover Atelier Workspace (dynamically synced with #ribbon)
   - Symmetric Ribbon Grouping & Live Translation Registry
   - Settings 2-Col Card Grids + Paper Appearance Toggle + Sync Hooks
   - Left-Click Accented Spanish Spell Quick-Fix Popover (#aegis-spell-popover)
   - Safe Zoom Routing (Ctrl+Wheel in sheet only + Clickable #zoom-pct 100%)
   ========================================================================== */
(() => {
  if (window.__aegisAdapterV2Mounted) return;
  window.__aegisAdapterV2Mounted = true;

  const AEGIS_SHARED = (window.__aegisStrataShared = window.__aegisStrataShared || {});
  const PAPER_MODE_KEY = 'aegis_strata_paper_mode';
  const CUSTOM_IGNORE_WORDS = (AEGIS_SHARED.ignoreWords = AEGIS_SHARED.ignoreWords || new Set());

  const ACCENTED_FALLBACK_FIXES = {
    pagina: 'página', paginas: 'páginas', accion: 'acción', acciones: 'acciones',
    tambien: 'también', facil: 'fácil', dificil: 'difícil', arbol: 'árbol',
    corazon: 'corazón', codigo: 'código', codigos: 'códigos', unico: 'único',
    unica: 'única', rapido: 'rápido', rapida: 'rápida', cafe: 'café',
    aqui: 'aquí', asi: 'así', ahi: 'ahí', despues: 'después', ademas: 'además',
    segun: 'según', edicion: 'edición', informacion: 'información',
    configuracion: 'configuración', aplicacion: 'aplicación', animacion: 'animación',
    version: 'versión', funcion: 'función', solucion: 'solución',
    descripcion: 'descripción', analisis: 'análisis', numero: 'número',
    numeros: 'números', titulo: 'título', capitulo: 'capítulo',
    parrafo: 'párrafo', indice: 'índice', grafico: 'gráfico', graficos: 'gráficos',
    practica: 'práctica', metodo: 'método', proposito: 'propósito',
    objetivo: 'objetivo', categoria: 'categoría', categorias: 'categorías',
    dia: 'día', dias: 'días', frio: 'frío', vacio: 'vacío',
    linea: 'línea', lineas: 'líneas', area: 'área', areas: 'áreas'
  };

  const EXTRA_I18N = {
    es: {
      hub_btn: 'Hub AEGIS',
      aegis_settings: 'Ajustes',
      file_menu: 'Archivo',
      dict_btn: 'Diccionario',
      dock_format: 'Formato',
      dock_insert: 'Insertar',
      dock_layout: 'Hoja y Vista',
      dock_wiki: 'Wiki y Citas',
      dock_layers: 'Capas',
      dock_undo: 'Deshacer',
      dock_redo: 'Rehacer',
      paper_label: 'Apariencia de la hoja',
      paper_theme: 'Adaptar al tema AEGIS',
      paper_light: 'Papel blanco clásico',
      spell_ignore: 'Ignorar',
      spell_add: '+ Diccionario',
      spell_no_sugg: 'Sin sugerencias directas',
      cat_edicion: 'Edición y Recortes',
      cat_revision: 'Revisión y Enfoque',
      cat_vistas: 'Vistas y Pizarras',
      cat_index_resources: 'Índice y Recursos',
      cat_doc_profile: 'Perfil de documento',
      cat_page_setup: 'Configuración de Hoja',
      cat_refs_style: 'Citas y Norma',
      qapp_growth: 'Desarrollo',
      qapp_finance: 'Finanzas',
      qapp_wiki: 'Wiki',
      lbl_clip: 'Recortar',
      lbl_find: 'Buscar',
      lbl_read: 'Leer voz',
      lbl_all: 'Todo',
      lbl_xray: 'Rayos X',
      lbl_audit: 'Auditor',
      lbl_sprint: 'Sprint',
      lbl_base: 'Capa Base',
      lbl_canvas: 'Lienzo',
      lbl_nodes: 'Nodos',
      lbl_timeline: 'Tiempo',
      lbl_board: 'Pizarra',
      help_tip: '¿Cómo usar Strata?',
      help_title: 'Guía rápida de Strata Studio',
      help_intro: 'Strata es tu estudio de escritura privado para cuentos, novelas, trabajos o apuntes largos, diseñado para trabajar sin distracciones:',
      help_c1_t: 'Cambio instantáneo con AEGIS',
      help_c1_d: 'Presiona Ctrl+Tab (o Alt+`) para saltar entre Strata y tu Wiki/Finanzas sin cerrar tu borrador ni perder el lugar.',
      help_c2_t: 'Perfiles de hoja y formato',
      help_c2_d: 'En Disposición -> Hoja elige Cuento, Novela, Paper o Normal para ajustar márgenes, tipografía e interlineado en 1 clic.',
      help_c3_t: 'Capas, recortes y Wiki integrada',
      help_c3_d: 'A la izquierda ordenas capítulos y escenas; a la derecha guardas ideas sueltas o consultas fichas Wiki sin salir de la página.',
      help_c4_t: 'Estilos visuales y corrector',
      help_c4_d: 'Alterna arriba entre Atelier (barra limpia), Bento o Cinta clásica, ajusta hoja clara/tema y revisa ortografía ES/EN.',
      help_foot_hint: 'Tip: Alt+` o Ctrl+Tab te devuelven a AEGIS al instante.',
      help_ok: 'Entendido',
    },
    en: {
      hub_btn: 'AEGIS Hub',
      aegis_settings: 'AEGIS Settings',
      file_menu: 'File',
      dict_btn: 'Dictionary',
      dock_format: 'Format',
      dock_insert: 'Insert',
      dock_layout: 'Page & View',
      dock_wiki: 'Wiki & Citations',
      dock_layers: 'Layers',
      dock_undo: 'Undo',
      dock_redo: 'Redo',
      paper_label: 'Sheet Appearance',
      paper_theme: 'Match AEGIS theme',
      paper_light: 'Classic bright paper',
      spell_ignore: 'Ignore',
      spell_add: '+ Dictionary',
      spell_no_sugg: 'No direct suggestions',
      cat_edicion: 'Edit & Clips',
      cat_revision: 'Review & Focus',
      cat_vistas: 'Views & Boards',
      cat_index_resources: 'Index & Assets',
      cat_doc_profile: 'Document Profile',
      cat_page_setup: 'Page Setup',
      cat_refs_style: 'Citations & Style',
      qapp_growth: 'Growth',
      qapp_finance: 'Finance',
      qapp_wiki: 'Wiki',
      lbl_clip: 'Clip',
      lbl_find: 'Find',
      lbl_read: 'Read',
      lbl_all: 'All',
      lbl_xray: 'X-Ray',
      lbl_audit: 'Audit',
      lbl_sprint: 'Sprint',
      lbl_base: 'Base Layer',
      lbl_canvas: 'Canvas',
      lbl_nodes: 'Nodes',
      lbl_timeline: 'Timeline',
      lbl_board: 'Board',
      help_tip: 'How to use Strata?',
      help_title: 'Strata Studio Quick Guide',
      help_intro: 'Strata is your private writing studio for stories, novels, papers, or long notes—clean and distraction-free:',
      help_c1_t: 'Instant switch with AEGIS',
      help_c1_d: 'Press Ctrl+Tab (or Alt+`) anytime to flip between Strata and your Wiki/Finance without closing or losing your draft.',
      help_c2_t: 'Page profiles & layout',
      help_c2_d: 'Under Layout -> Sheet pick Short Story, Novel, Paper, or Normal to configure margins, type, and line height in 1 click.',
      help_c3_t: 'Layers, scraps & built-in Wiki',
      help_c3_d: 'Organize chapters/layers on the left, and keep loose scraps or open Wiki dossiers on the right beside your manuscript.',
      help_c4_t: 'Workspace styles & spellcheck',
      help_c4_d: 'Switch top bars between Atelier (clean), Bento, or classic Ribbon, pick paper brightness, and run EN/ES spellcheck.',
      help_foot_hint: 'Tip: Ctrl+Tab or Alt+` switches straight back to AEGIS.',
      help_ok: 'Got it',
    }
  };

  function getLang() {
    const raw =
      window.StrataI18n?.language ||
      (typeof state !== 'undefined' ? state?.config?.language : null) ||
      localStorage.getItem('strata_language') ||
      'es';
    return String(raw).toLowerCase().startsWith('en') ? 'en' : 'es';
  }

  function t(key) {
    const lang = getLang();
    return EXTRA_I18N[lang]?.[key] || EXTRA_I18N.es[key] || key;
  }

  function preserveCase(orig, candidate) {
    if (!orig || !candidate) return candidate;
    if (orig === orig.toUpperCase() && orig.length > 1) return candidate.toUpperCase();
    if (orig[0] === orig[0].toUpperCase()) {
      return candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }
    return candidate;
  }

  function getPaperMode() {
    try {
      const saved = localStorage.getItem(PAPER_MODE_KEY);
      return saved === 'light' ? 'light' : 'theme';
    } catch (_) {
      return 'theme';
    }
  }

  function applyPaperMode(mode) {
    const clean = mode === 'light' ? 'light' : 'theme';
    try { localStorage.setItem(PAPER_MODE_KEY, clean); } catch (_) {}
    document.body.setAttribute('data-aegis-paper-mode', clean);
    const sel = document.getElementById('aegis-paper-mode-select');
    if (sel) sel.value = clean;
  }

  function syncHomeBranding() {
    const h1 = document.querySelector('#home-screen .home-title-row h1');
    if (h1 && (h1.textContent !== 'Strata' || /kairos/i.test(h1.textContent))) {
      h1.textContent = 'Strata';
    }
    document.querySelectorAll('.home-version-badge').forEach((badge) => {
      badge.textContent = 'AEGIS Studio';
    });
  }

  function syncHomeState() {
    syncHomeBranding();
    const home = document.getElementById('home-screen');
    const isHomeOpen =
      document.body.classList.contains('home-open') ||
      (home && !home.hidden && home.getAttribute('aria-hidden') !== 'true' && home.style.display !== 'none' && getComputedStyle(home).display !== 'none');
    document.body.classList.toggle('aegis-on-home', Boolean(isHomeOpen));
    if (isHomeOpen) {
      closeAtelierPopover();
      closeSpellPopover();
    }
  }

  function openStrataHelpModal() {
    document.getElementById('aegis-strata-help-modal')?.remove();
    const dlg = document.createElement('dialog');
    dlg.className = 'v8-dialog aegis-strata-help-dialog';
    dlg.id = 'aegis-strata-help-modal';
    const cardIcons = {
      '01': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
      '02': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
      '03': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
      '04': '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    };
    const cards = [
      ['01', t('help_c1_t'), t('help_c1_d')],
      ['02', t('help_c2_t'), t('help_c2_d')],
      ['03', t('help_c3_t'), t('help_c3_d')],
      ['04', t('help_c4_t'), t('help_c4_d')],
    ];
    const cardsHtml = cards
      .map(
        ([num, title, desc]) =>
          `<div class="aegis-strata-help-card">` +
          `<div class="aegis-strata-help-card-head"><span class="aegis-strata-help-num">${cardIcons[num] || num}</span><span class="aegis-strata-help-step">${num}</span><h4>${title}</h4></div>` +
          `<p>${desc}</p>` +
          `</div>`
      )
      .join('');
    dlg.innerHTML =
      `<div class="v8-dialog-head">` +
      `<div class="aegis-strata-help-title-wrap"><span class="aegis-strata-help-badge"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span><div><span class="aegis-strata-help-kicker">AEGIS // STRATA STUDIO</span><h3>${t('help_title')}</h3></div></div>` +
      `<button type="button" class="icon-btn aegis-strata-help-close" id="aegis-sh-close" aria-label="Close">✕</button>` +
      `</div>` +
      `<div class="aegis-strata-help-body">` +
      `<p class="aegis-strata-help-intro">${t('help_intro')}</p>` +
      `<div class="aegis-strata-help-grid">${cardsHtml}</div>` +
      `<div class="aegis-strata-help-foot">` +
      `<span class="aegis-strata-help-foot-hint">${t('help_foot_hint')}</span>` +
      `<button type="button" class="btn primary" id="aegis-sh-ok">${t('help_ok')}</button>` +
      `</div>` +
      `</div>`;
    document.body.appendChild(dlg);
    const close = () => {
      try { if (dlg.open) dlg.close(); } catch (_) {}
      dlg.remove();
    };
    dlg.querySelector('#aegis-sh-close')?.addEventListener('click', close);
    dlg.querySelector('#aegis-sh-ok')?.addEventListener('click', close);
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) close();
    });
    if (typeof dlg.showModal === 'function') {
      try {
        dlg.showModal();
      } catch (_) {
        dlg.setAttribute('open', '');
      }
    } else {
      dlg.setAttribute('open', '');
    }
  }
  window.__aegisOpenStrataHelp = openStrataHelpModal;

  function upgradeTitlebar() {
    const fileBtn = document.getElementById('btn-file-menu');
    if (fileBtn && !fileBtn.dataset.aegisIconUpgraded) {
      fileBtn.dataset.aegisIconUpgraded = '1';
      fileBtn.classList.add('aegis-icon-only');
      fileBtn.setAttribute('title', t('file_menu'));
      fileBtn.setAttribute('aria-label', t('file_menu'));
      fileBtn.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" style="pointer-events:none;flex-shrink:0"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';
    } else if (fileBtn) {
      fileBtn.setAttribute('title', t('file_menu'));
      fileBtn.setAttribute('aria-label', t('file_menu'));
    }

    const aegisSettingsBtn = document.getElementById('aegis-settings-btn');
    if (aegisSettingsBtn) {
      aegisSettingsBtn.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" style="pointer-events:none;flex-shrink:0"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="9" y1="11" x2="15" y2="11"/><line x1="9" y1="15" x2="15" y2="15"/></svg>' +
        `<span class="aegis-btn-label">${t('aegis_settings')}</span>`;
      aegisSettingsBtn.setAttribute('title', t('aegis_settings'));
    }

    const hubBtn = document.getElementById('aegis-hub-back-btn') || document.getElementById('aegis-hub-btn');
    if (hubBtn) {
      const lbl = hubBtn.querySelector('.aegis-btn-label, span');
      if (lbl) lbl.textContent = t('hub_btn');
    }

    const strataHelpBtn = document.getElementById('aegis-strata-help-btn');
    if (strataHelpBtn) {
      strataHelpBtn.setAttribute('title', t('help_tip'));
      strataHelpBtn.setAttribute('aria-label', t('help_tip'));
    }

    document.querySelectorAll('#aegis-quick-app-switch .aegis-quick-app-btn[data-switch-app]').forEach((btn) => {
      const id = btn.dataset.switchApp;
      const lbl = btn.querySelector('.aegis-qapp-lbl');
      if (lbl && id && EXTRA_I18N[getLang()]?.[`qapp_${id}`]) {
        lbl.textContent = t(`qapp_${id}`);
      }
    });
  }

  function styleRibbonCategoryTool(btn, shortLabel, fallbackPathD, fullTip) {
    if (!btn) return null;
    delete btn.dataset.iconOnly;
    btn.classList.remove('editorial-icon', 'aegis-rb-compact');
    btn.classList.add('aegis-ribbon-tool');

    const tip =
      fullTip ||
      btn.dataset.tip ||
      btn.getAttribute('title') ||
      btn.getAttribute('aria-label') ||
      shortLabel;
    if (tip) {
      btn.dataset.tip = tip;
      btn.setAttribute('aria-label', tip);
      btn.removeAttribute('title');
    }

    const existingSvg = btn.querySelector('svg');
    const existingIc = btn.querySelector('i.ic');
    if (!existingSvg && (!existingIc || !existingIc.querySelector('svg'))) {
      if (existingIc && typeof window.ICONS === 'object' && existingIc.dataset?.i && window.ICONS[existingIc.dataset.i]) {
        existingIc.innerHTML = window.ICONS[existingIc.dataset.i];
      } else if (fallbackPathD && typeof AEGIS_SHARED.svgIcon === 'function') {
        btn.prepend(AEGIS_SHARED.svgIcon(fallbackPathD, '0 0 24 24', 13));
      }
    }

    Array.from(btn.childNodes).forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        node.remove();
      } else if (
        node.nodeType === Node.ELEMENT_NODE &&
        !node.matches('svg, i.ic, .color-bar, .aegis-rb-short-label')
      ) {
        node.remove();
      }
    });

    let lbl = btn.querySelector('.aegis-rb-short-label');
    if (!lbl) {
      lbl = document.createElement('span');
      lbl.className = 'aegis-rb-short-label';
      btn.appendChild(lbl);
    }
    lbl.textContent = shortLabel;
    return btn;
  }

  function findGroupByLabels(ribbon, tabKey, labelPatterns) {
    const groups = Array.from(ribbon.querySelectorAll(':scope > .rb-group'));
    return groups.find((grp) => {
      if ((grp.dataset.ribbonTab || 'inicio') !== tabKey) return false;
      const txt = grp.querySelector(':scope > .rb-label')?.textContent?.trim() || '';
      return labelPatterns.some((pat) => (pat instanceof RegExp ? pat.test(txt) : txt === pat));
    }) || null;
  }

  function buildOrUpdateCategoryGroup(ribbon, tabKey, className, labelText, toolButtons, collapseBtn) {
    const valid = toolButtons.filter(Boolean);
    if (!valid.length) return null;

    let grp = ribbon.querySelector(`:scope > .rb-group.${className}`);
    if (!grp) {
      grp = document.createElement('div');
      grp.className = `rb-group ${className}`;
    }
    if (grp.dataset.ribbonTab !== tabKey) {
      grp.dataset.ribbonTab = tabKey;
    }

    let body = grp.querySelector(':scope > .rb-body.aegis-cat-grid');
    if (!body) {
      body = document.createElement('div');
      body.className = 'rb-body aegis-cat-grid';
    }
    const childrenMatch =
      body.children.length === valid.length &&
      valid.every((btn, idx) => body.children[idx] === btn);
    if (!childrenMatch) {
      Array.from(body.children).forEach((child) => {
        if (!valid.includes(child)) child.remove();
      });
      valid.forEach((btn, idx) => {
        const currentAtIdx = body.children[idx];
        if (currentAtIdx !== btn) {
          body.insertBefore(btn, currentAtIdx || null);
        }
      });
    }

    let lbl = grp.querySelector(':scope > .rb-label');
    if (!lbl) {
      lbl = document.createElement('div');
      lbl.className = 'rb-label';
    }
    if (lbl.textContent !== labelText) {
      lbl.textContent = labelText;
    }

    if (grp.firstElementChild !== body) grp.prepend(body);
    if (body.nextElementSibling !== lbl) grp.appendChild(lbl);

    if (collapseBtn && collapseBtn.parentNode === ribbon) {
      if (grp.parentNode !== ribbon) {
        ribbon.insertBefore(grp, collapseBtn);
      }
    } else if (grp.parentNode !== ribbon) {
      ribbon.appendChild(grp);
    }
    return grp;
  }

  function reorganizeRibbonCategories() {
    const ribbon = document.getElementById('ribbon');
    if (!ribbon) return;
    if (ribbon.dataset.aegisReorganizing === '1') return;
    ribbon.dataset.aegisReorganizing = '1';

    try {
      const collapseBtn = document.getElementById('btn-collapse-ribbon');

      // 1. Pestaña Inicio: reagrupar Recortes + Utilidades + Revisión + Espacio y Vistas Rápidas en 3 categorías simétricas 2x2
      const hasQuickOrBaseTools = Boolean(
        document.getElementById('quick-views-group') ||
        document.getElementById('btn-xray') ||
        ribbon.querySelector('.aegis-cat-edicion, .aegis-cat-revision, .aegis-cat-vistas')
      );

      if (hasQuickOrBaseTools) {
        const btnClip =
          document.getElementById('aegis-btn-clip') ||
          ribbon.querySelector('[data-tip*="Recortar al cajón"], [aria-label*="Recortar al cajón"]');
        if (btnClip && !btnClip.id) btnClip.id = 'aegis-btn-clip';

        const btnSearch11 = document.getElementById('search11-button');
        const oldUtils = findGroupByLabels(ribbon, 'inicio', ['Utilidades']);
        const oldSearch = oldUtils?.querySelector('[data-tip*="Buscar y reemplazar"], [aria-label*="Buscar y reemplazar"]');
        if (btnSearch11 && oldSearch && oldSearch !== btnSearch11) {
          oldSearch.remove();
        }
        const btnSearch = btnSearch11 || oldSearch;

        const btnVoice =
          document.getElementById('aegis-btn-voice') ||
          ribbon.querySelector('[data-tip*="Leer en voz alta"], [aria-label*="Leer en voz alta"]');
        if (btnVoice && !btnVoice.id) btnVoice.id = 'aegis-btn-voice';

        const btnSelectAll =
          document.getElementById('aegis-btn-select-all') ||
          ribbon.querySelector('[data-tip*="Seleccionar todo"], [aria-label*="Seleccionar todo"]');
        if (btnSelectAll && !btnSelectAll.id) btnSelectAll.id = 'aegis-btn-select-all';

        const btnXray = document.getElementById('btn-xray');
        const btnAuditor = document.getElementById('quick-auditor');
        const btnSprint =
          document.getElementById('aegis-btn-sprint') ||
          ribbon.querySelector('[data-v11*="Sprint"], [aria-label*="Sprint"]');
        if (btnSprint && !btnSprint.id) btnSprint.id = 'aegis-btn-sprint';
        const btnBase = document.getElementById('status-return-base');

        const btnCanvas = document.getElementById('quick-canvas');
        const btnGraph = document.getElementById('quick-graph');
        const btnTimeline = document.getElementById('quick-timeline');

        let btnBoard = document.getElementById('aegis-quick-corkboard');
        if (!btnBoard) {
          btnBoard = document.createElement('button');
          btnBoard.type = 'button';
          btnBoard.id = 'aegis-quick-corkboard';
          btnBoard.className = 'rb-btn quick-view';
          btnBoard.addEventListener('mousedown', (e) => e.preventDefault());
          btnBoard.addEventListener('click', () => {
            if (typeof window.closeHomeScreen === 'function') window.closeHomeScreen();
            if (window.StrataCanvas?.active) window.StrataCanvas.hide?.();
            if (typeof state !== 'undefined' && state?.ui?.planningView) window.StrataPlanning?.show?.(null);
            const targetView =
              typeof state !== 'undefined' && state?.config?.page?.view_mode === 'corkboard'
                ? 'pages'
                : 'corkboard';
            document.querySelector(`#seg-view button[data-view="${targetView}"]`)?.click();
          });
        }

        const editTools = [
          styleRibbonCategoryTool(btnClip, t('lbl_clip'), 'M6 4v12a6 6 0 0 0 12 0V7|M18 7a2 2 0 1 0-4 0v9a2 2 0 0 1-4 0V4', 'Recortar selección al cajón (Ctrl+Shift+X)'),
          styleRibbonCategoryTool(btnSearch, t('lbl_find'), 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|m21 21-4.3-4.3', 'Buscar y reemplazar (Ctrl+F / Ctrl+H)'),
          styleRibbonCategoryTool(btnVoice, t('lbl_read'), 'M11 5 6 9H2v6h4l5 4z|M15.5 8.5a5 5 0 0 1 0 7', 'Leer selección o documento en voz alta'),
          styleRibbonCategoryTool(btnSelectAll, t('lbl_all'), 'M8 3H5a2 2 0 0 0-2 2v3|M21 8V5a2 2 0 0 0-2-2h-3|M3 16v3a2 2 0 0 0 2 2h3|M16 21h3a2 2 0 0 0 2-2v-3|M7 12h10', 'Seleccionar todo el texto (Ctrl+A)'),
        ];
        const reviewTools = [
          styleRibbonCategoryTool(btnXray, t('lbl_xray'), 'M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z|M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'Modo Rayos X Editorial'),
          styleRibbonCategoryTool(btnAuditor, t('lbl_audit'), 'M9 11l3 3L22 4|M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11', 'Auditor de rigor'),
          styleRibbonCategoryTool(btnSprint, t('lbl_sprint'), 'M12 13m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0|M12 9v4l3 2|M9 3h6', 'Sprint / Pomodoro'),
          styleRibbonCategoryTool(btnBase, t('lbl_base'), 'M12 2 2 7l10 5 10-5z|M2 12l10 5 10-5|M2 17l10 5 10-5', 'Volver a Capa Base (Esc)'),
        ];
        const viewTools = [
          styleRibbonCategoryTool(btnCanvas, t('lbl_canvas'), 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z|M8 9h8|M8 14h5', 'Lienzo libre / Tender'),
          styleRibbonCategoryTool(btnGraph, t('lbl_nodes'), 'M6 6m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0|M18 7m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0|M12 18m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0|M8.2 7.2l2.6 8.6|M15.8 8.3l-2.6 7.5|M8.5 6.3l7 0.5', 'Mapa de nodos'),
          styleRibbonCategoryTool(btnTimeline, t('lbl_timeline'), 'M3 12h18|M7 8v8|M12 7v10|M17 9v6', 'Línea de tiempo'),
          styleRibbonCategoryTool(btnBoard, t('lbl_board'), 'M3 4h8v7H3z|M13 4h8v7h-8z|M3 13h8v7H3z|M13 13h8v7h-8z', 'Pizarra de Estructura'),
        ];

        buildOrUpdateCategoryGroup(ribbon, 'inicio', 'aegis-cat-edicion', t('cat_edicion'), editTools, collapseBtn);
        buildOrUpdateCategoryGroup(ribbon, 'inicio', 'aegis-cat-revision', t('cat_revision'), reviewTools, collapseBtn);
        buildOrUpdateCategoryGroup(ribbon, 'inicio', 'aegis-cat-vistas', t('cat_vistas'), viewTools, collapseBtn);

        // Remover grupos huérfanos antiguos cuyos botones ya fueron movidos
        ['Recortes', 'Utilidades', 'Revisión', 'Espacio y Vistas Rápidas'].forEach((oldName) => {
          const oldGrp = findGroupByLabels(ribbon, 'inicio', [oldName]);
          if (oldGrp && !oldGrp.classList.contains('aegis-cat-edicion') && !oldGrp.classList.contains('aegis-cat-revision') && !oldGrp.classList.contains('aegis-cat-vistas')) {
            if (oldGrp.querySelectorAll('button, select').length === 0) {
              oldGrp.remove();
            }
          }
        });
        const qvg = document.getElementById('quick-views-group');
        if (qvg && qvg.querySelectorAll('button, select').length === 0) {
          qvg.remove();
        }
      }

      // 2. Insertar: fusionar grupo solitario 'Inspiración' dentro de 'Índice y Recursos'
      const idxGrp = findGroupByLabels(ribbon, 'insertar', ['Índice', 'Índice y Recursos', 'Index & Assets']);
      const inspGrp = findGroupByLabels(ribbon, 'insertar', ['Inspiración']);
      if (idxGrp) {
        if (inspGrp && inspGrp !== idxGrp) {
          const idxBody = idxGrp.querySelector(':scope > .rb-body');
          if (idxBody) {
            inspGrp.querySelectorAll('button, select').forEach((node) => idxBody.appendChild(node));
          }
          inspGrp.remove();
        }
        const idxLbl = idxGrp.querySelector(':scope > .rb-label');
        if (idxLbl) idxLbl.textContent = t('cat_index_resources');
      }

      // 3. Disposición (Hoja): fusionar grupo solitario 'Formato de página' dentro de 'Configuración de Hoja' y ordenar Perfil primero
      const profileGrp = document.getElementById('doc-profile-group');
      const pageGrp = findGroupByLabels(ribbon, 'hoja', ['Hoja en vivo', 'Configuración de Hoja', 'Page Setup']);
      if (profileGrp) {
        const profLbl = profileGrp.querySelector(':scope > .rb-label');
        if (profLbl) profLbl.textContent = t('cat_doc_profile');
        if (pageGrp && pageGrp.parentNode === ribbon) {
          ribbon.insertBefore(profileGrp, pageGrp);
        }
      }
      const fmtGrp = findGroupByLabels(ribbon, 'hoja', ['Formato de página']);
      if (pageGrp) {
        if (fmtGrp && fmtGrp !== pageGrp) {
          const pageBody = pageGrp.querySelector(':scope > .rb-body');
          if (pageBody) {
            fmtGrp.querySelectorAll('button, select').forEach((node) => pageBody.appendChild(node));
          }
          fmtGrp.remove();
        }
        const pageLbl = pageGrp.querySelector(':scope > .rb-label');
        if (pageLbl) pageLbl.textContent = t('cat_page_setup');
      }

      // 4. Referencias e Investigación: integrar selector suelto #citation-style dentro de 'Citas y Norma'
      const citStyleEl = document.getElementById('citation-style');
      const refGrp = findGroupByLabels(ribbon, 'referencias', ['Referencias', 'Citas y Norma', 'Citations & Style']);
      if (refGrp && citStyleEl) {
        const refBody = refGrp.querySelector(':scope > .rb-body');
        const oldWrapperGrp = citStyleEl.closest('#ribbon > .rb-group');
        if (refBody && oldWrapperGrp && oldWrapperGrp !== refGrp && !oldWrapperGrp.querySelector(':scope > .rb-label')) {
          citStyleEl.classList.add('rb-select', 'aegis-norm-select');
          refBody.appendChild(citStyleEl);
          oldWrapperGrp.remove();
        }
        const refLbl = refGrp.querySelector(':scope > .rb-label');
        if (refLbl) refLbl.textContent = t('cat_refs_style');
      }

      // Sincronizar visibilidad de la pestaña activa inmediatamente
      const activeTab = document.querySelector('#ribbon-tabs .ribbon-tab.active')?.dataset?.tab || 'inicio';
      ribbon.dataset.activeTab = activeTab;
      if (document.body) document.body.dataset.strataRibbonTab = activeTab;
      ribbon.querySelectorAll(':scope > .rb-group').forEach((g) => {
        g.hidden = (g.dataset.ribbonTab || 'inicio') !== activeTab;
      });
    } finally {
      ribbon.dataset.aegisReorganizing = '0';
    }
  }

  function normalizeRibbonSymmetry() {
    const groups = document.querySelectorAll('#ribbon .rb-group');
    groups.forEach((grp) => {
      const controls = grp.querySelectorAll('button, select');
      const hasSelect = grp.querySelector('select') !== null;
      const shouldCompact = !hasSelect && controls.length > 0 && controls.length <= 2;
      grp.classList.toggle('aegis-rb-compact', shouldCompact);
    });
  }

  function buildAtelierPopover() {
    let pop = document.getElementById('aegis-atelier-popover');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'aegis-atelier-popover';
      pop.hidden = true;
      document.body.appendChild(pop);
    }
    return pop;
  }

  function closeAtelierPopover() {
    const pop = document.getElementById('aegis-atelier-popover');
    if (pop) pop.hidden = true;
    document.querySelectorAll('#aegis-atelier-dock .atelier-btn[data-atelier-tab]').forEach((b) => {
      b.classList.remove('is-open');
      b.setAttribute('aria-expanded', 'false');
    });
  }

  function resolveRibbonGroupsByIndex(idx) {
    const fallbackTabs = ['inicio', 'insertar', 'hoja', 'referencias', 'estructura'];
    const tabBtns = Array.from(document.querySelectorAll('#ribbon-tabs [data-tab], #ribbon-tabs button'));
    const tabKey = tabBtns[idx]?.dataset?.tab || fallbackTabs[idx] || 'inicio';
    const directGroups = Array.from(document.querySelectorAll('#ribbon > .rb-group')).filter(
      (grp) => (grp.dataset.ribbonTab || 'inicio') === tabKey
    );
    if (directGroups.length > 0) return directGroups;
    const legacyPane =
      document.querySelector(`#ribbon .rb-tab[data-tab="${tabKey}"]`) ||
      document.querySelector(`#ribbon [data-tab="${tabKey}"]`);
    if (legacyPane) {
      const nested = Array.from(legacyPane.querySelectorAll('.rb-group'));
      return nested.length > 0 ? nested : [legacyPane];
    }
    return [];
  }

  function cleanAtelierChipLabel(raw) {
    if (!raw) return '';
    return String(raw)
      .replace(/\s*\([^)]*\)\s*/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function openAtelierPopover(tabIdx, titleText, triggerBtn) {
    const pop = buildAtelierPopover();
    const wasSameOpen = !pop.hidden && Number(pop.dataset.tabIdx) === tabIdx;
    closeAtelierPopover();
    if (wasSameOpen) return;

    const groups = resolveRibbonGroupsByIndex(tabIdx);
    if (!groups.length) return;

    pop.dataset.tabIdx = String(tabIdx);
    pop.innerHTML = '';

    const dockEl = document.getElementById('aegis-atelier-dock');
    if (dockEl) {
      const dockRect = dockEl.getBoundingClientRect();
      if (dockRect && dockRect.bottom > 0) {
        pop.style.top = `${Math.round(dockRect.bottom + 6)}px`;
        pop.style.bottom = 'auto';
      }
    }

    const head = document.createElement('div');
    head.className = 'atelier-pop-head';
    const title = document.createElement('div');
    title.className = 'atelier-pop-title';
    title.textContent = titleText;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'atelier-pop-close';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', closeAtelierPopover);
    head.append(title, closeBtn);
    pop.appendChild(head);

    const sections = document.createElement('div');
    sections.className = 'atelier-pop-sections';

    groups.forEach((grp) => {
      if (grp.classList.contains('quick-views-group')) return;
      if (grp.querySelectorAll('button, select').length === 0) return;
      const card = document.createElement('div');
      card.className = 'atelier-pop-card';
      const lbl =
        grp.querySelector('.rb-label')?.textContent?.trim() ||
        grp.querySelector('label > span, label')?.textContent?.trim();
      if (lbl) {
        const cardTitle = document.createElement('div');
        cardTitle.className = 'atelier-pop-card-label';
        cardTitle.textContent = lbl;
        card.appendChild(cardTitle);
      }

      const grid = document.createElement('div');
      grid.className = 'atelier-pop-grid';

      const interactiveEls = grp.querySelectorAll('button, select');
      interactiveEls.forEach((origEl) => {
        if (
          origEl.hidden ||
          origEl.style.display === 'none' ||
          origEl.classList.contains('size-drop') ||
          origEl.id === 'btn-new-blank' ||
          origEl.id === 'btn-collapse-ribbon'
        ) {
          return;
        }
        if (origEl.tagName === 'SELECT') {
          const selClone = document.createElement('select');
          selClone.className = 'atelier-pop-select';
          Array.from(origEl.options).forEach((opt) => {
            const o = document.createElement('option');
            o.value = opt.value;
            o.textContent = opt.textContent;
            selClone.appendChild(o);
          });
          selClone.value = origEl.value;
          selClone.addEventListener('change', () => {
            origEl.value = selClone.value;
            origEl.dispatchEvent(new Event('change', { bubbles: true }));
          });
          grid.appendChild(selClone);
        } else {
          const origSvg = origEl.querySelector('svg');
          const ownText = origEl.textContent?.replace(/\s+/g, ' ').trim() || '';
          const tipText =
            cleanAtelierChipLabel(
              origEl.getAttribute('data-tooltip') ||
              origEl.getAttribute('title') ||
              origEl.getAttribute('aria-label') ||
              ''
            );
          if (!origSvg && !ownText && !tipText) return;

          const btnClone = document.createElement('button');
          btnClone.type = 'button';
          btnClone.className = 'atelier-pop-btn';
          if (tipText || ownText) {
            btnClone.title = tipText || ownText;
          }
          const isActive =
            origEl.classList.contains('active') || origEl.getAttribute('aria-pressed') === 'true';
          if (isActive) btnClone.classList.add('is-active');

          if (origSvg) {
            const icWrap = document.createElement('i');
            icWrap.className = 'ic';
            icWrap.style.pointerEvents = 'none';
            const svgClone = origSvg.cloneNode(true);
            svgClone.style.pointerEvents = 'none';
            svgClone.removeAttribute('width');
            svgClone.removeAttribute('height');
            icWrap.appendChild(svgClone);
            btnClone.appendChild(icWrap);
          }

          if (ownText) {
            const span = document.createElement('span');
            span.textContent = cleanAtelierChipLabel(ownText);
            btnClone.appendChild(span);
          } else if (origSvg) {
            btnClone.classList.add('icon-only');
            if (!btnClone.getAttribute('aria-label') && tipText) {
              btnClone.setAttribute('aria-label', tipText);
            }
          } else if (tipText) {
            const span = document.createElement('span');
            span.textContent = tipText;
            btnClone.appendChild(span);
          }

          btnClone.addEventListener('mousedown', (e) => e.preventDefault());
          btnClone.addEventListener('click', () => {
            origEl.click();
            requestAnimationFrame(() => {
              const nowActive =
                origEl.classList.contains('active') || origEl.getAttribute('aria-pressed') === 'true';
              btnClone.classList.toggle('is-active', nowActive);
            });
          });
          grid.appendChild(btnClone);
        }
      });

      if (grid.children.length > 0) {
        card.appendChild(grid);
        sections.appendChild(card);
      }
    });

    pop.appendChild(sections);
    pop.hidden = false;
    if (triggerBtn) {
      triggerBtn.classList.add('is-open');
      triggerBtn.setAttribute('aria-expanded', 'true');
    }
  }

  function enhanceAtelierDock(force) {
    const dock = document.getElementById('aegis-atelier-dock');
    if (!dock) return;
    const curLang = getLang();
    if (!force && dock.dataset.aegisDockUpgraded === '1' && dock.dataset.aegisLang === curLang) {
      return;
    }
    dock.dataset.aegisDockUpgraded = '1';
    dock.dataset.aegisLang = curLang;

    const specs = [
      { tabIdx: 0, key: 'dock_format', icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6V4.5a.5.5 0 0 1 .5-.5h13a.5.5 0 0 1 .5.5V6"/><path d="M12 4v15.5"/><path d="M8.5 19.5h7"/></svg>' },
      { tabIdx: 1, key: 'dock_insert', icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="M12 8.5v7"/><path d="M8.5 12h7"/></svg>' },
      { tabIdx: 2, key: 'dock_layout', icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8.5h8"/><path d="M8 12.5h8"/><path d="M8 16.5h5"/></svg>' },
      { tabIdx: 3, key: 'dock_wiki', icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 19.2A2.3 2.3 0 0 1 6.8 17H19.5"/><path d="M6.8 3.5H19.5v17H6.8a2.3 2.3 0 0 1-2.3-2.3V5.8a2.3 2.3 0 0 1 2.3-2.3z"/></svg>' },
      { tabIdx: 4, key: 'dock_layers', icon: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5L3 8l9 4.5L21 8l-9-4.5z"/><path d="M3 12.5L12 17l9-4.5"/><path d="M3 16.5L12 21l9-4.5"/></svg>' }
    ];

    dock.innerHTML = '';
    specs.forEach((sp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'atelier-btn';
      btn.dataset.atelierTab = String(sp.tabIdx);
      btn.setAttribute('aria-expanded', 'false');
      btn.innerHTML = `${sp.icon}<span>${t(sp.key)}</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openAtelierPopover(sp.tabIdx, t(sp.key), btn);
      });
      dock.appendChild(btn);
    });

    const quickSep = document.createElement('span');
    quickSep.className = 'atelier-sep';
    dock.appendChild(quickSep);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'atelier-btn';
    undoBtn.title = t('dock_undo');
    undoBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M9 13.5L4.5 9 9 4.5"/><path d="M4.5 9h10a5 5 0 0 1 5 5v1a4.5 4.5 0 0 1-4.5 4.5H12"/></svg>';
    undoBtn.addEventListener('click', () => document.getElementById('btn-undo')?.click());

    const redoBtn = document.createElement('button');
    redoBtn.type = 'button';
    redoBtn.className = 'atelier-btn';
    redoBtn.title = t('dock_redo');
    redoBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M15 13.5L19.5 9 15 4.5"/><path d="M19.5 9h-10a5 5 0 0 0-5 5v1a4.5 4.5 0 0 0 4.5 4.5H12"/></svg>';
    redoBtn.addEventListener('click', () => document.getElementById('btn-redo')?.click());

    const dictBtn = document.createElement('button');
    dictBtn.type = 'button';
    dictBtn.className = 'atelier-btn';
    dictBtn.innerHTML = `<span>${t('dict_btn')}</span>`;
    dictBtn.addEventListener('click', () => {
      document.querySelector('.aegis-dict-trigger')?.click();
    });

    dock.append(undoBtn, redoBtn, dictBtn);

    if (!window.__aegisAtelierOutsideBound) {
      window.__aegisAtelierOutsideBound = true;
      document.addEventListener('click', (e) => {
        const pop = document.getElementById('aegis-atelier-popover');
        if (!pop || pop.hidden) return;
        if (e.target.closest('#aegis-atelier-popover') || e.target.closest('#aegis-atelier-dock')) return;
        closeAtelierPopover();
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAtelierPopover();
      });
    }
  }

  function organizeSettingsPanesIntoCards() {
    const modal = document.getElementById('modal-settings');
    if (!modal) return;

    const panes = modal.querySelectorAll('.stab');
    panes.forEach((pane) => {
      if (pane.dataset.aegisCardsOrganized === '1') return;
      pane.dataset.aegisCardsOrganized = '1';

      let grid = null;
      const children = Array.from(pane.children);
      children.forEach((child) => {
        if (child.classList.contains('s-row') && !child.classList.contains('s-card-wide')) {
          if (!grid) {
            grid = document.createElement('div');
            grid.className = 's-card-grid';
            pane.insertBefore(grid, child);
          }
          grid.appendChild(child);
        } else {
          grid = null;
        }
      });
    });

    // Inject Paper Appearance card right after #aegis-fusion-lang-select's row
    const langSel = document.getElementById('aegis-fusion-lang-select');
    if (langSel && !document.getElementById('aegis-paper-mode-select')) {
      const langRow = langSel.closest('.s-row');
      const container = langRow?.parentElement;
      if (container) {
        const paperRow = document.createElement('div');
        paperRow.className = 's-row';
        const paperLbl = document.createElement('span');
        paperLbl.id = 'aegis-paper-mode-label';
        paperLbl.textContent = t('paper_label');
        const paperSel = document.createElement('select');
        paperSel.id = 'aegis-paper-mode-select';
        paperSel.className = 's-select';

        const optTheme = document.createElement('option');
        optTheme.value = 'theme';
        optTheme.textContent = t('paper_theme');
        const optLight = document.createElement('option');
        optLight.value = 'light';
        optLight.textContent = t('paper_light');

        paperSel.append(optTheme, optLight);
        paperSel.value = getPaperMode();
        paperSel.addEventListener('change', () => applyPaperMode(paperSel.value));

        paperRow.append(paperLbl, paperSel);
        langRow.insertAdjacentElement('afterend', paperRow);
      }
    }

    // Sync controls inside Settings every time this runs
    if (langSel) langSel.value = getLang();
    const paperSel = document.getElementById('aegis-paper-mode-select');
    if (paperSel) {
      paperSel.value = getPaperMode();
      if (paperSel.options[0]) paperSel.options[0].textContent = t('paper_theme');
      if (paperSel.options[1]) paperSel.options[1].textContent = t('paper_light');
    }
    const paperLbl = document.getElementById('aegis-paper-mode-label');
    if (paperLbl) paperLbl.textContent = t('paper_label');
  }

  function findSpellSuggestions(word, span) {
    const suggestions = [];
    const pushUnique = (val) => {
      if (!val || typeof val !== 'string') return;
      const cleaned = val.trim();
      if (cleaned && !suggestions.includes(cleaned)) suggestions.push(cleaned);
    };

    const rawAttr = span?.dataset?.suggestion || span?.dataset?.fix || '';
    if (rawAttr) pushUnique(rawAttr);
    const listAttr = span?.dataset?.suggestions || '';
    if (listAttr) listAttr.split(',').forEach(pushUnique);

    const low = word.toLowerCase();
    if (ACCENTED_FALLBACK_FIXES[low]) {
      pushUnique(preserveCase(word, ACCENTED_FALLBACK_FIXES[low]));
    }
    const ed = span?.closest?.('.page-editor, .rich-editor, #parallel-editor, .editor, [contenteditable="true"]');
    const langHint = typeof AEGIS_SHARED.detectDocumentLanguage === 'function'
      ? AEGIS_SHARED.detectDocumentLanguage(ed?.innerText || '')
      : (window.StrataI18n?.language === 'en' ? 'en' : 'es');
    const directHit = typeof AEGIS_SHARED.lookupWordSuggestion === 'function'
      ? AEGIS_SHARED.lookupWordSuggestion(word, langHint)
      : null;
    if (directHit?.suggestion) pushUnique(directHit.suggestion);

    if (window.StrataSmartDictionary && typeof window.StrataSmartDictionary.suggest === 'function') {
      try {
        const res = window.StrataSmartDictionary.suggest(word, langHint);
        if (Array.isArray(res)) res.forEach((s) => pushUnique(preserveCase(word, s)));
      } catch (_) {}
    }
    return suggestions.slice(0, 5);
  }

  function closeSpellPopover() {
    const pop = document.getElementById('aegis-spell-popover');
    if (pop) pop.hidden = true;
  }

  function replaceSpellSpanText(span, replacement, editorHint, rawWordHint) {
    const editor =
      (span && span.closest && span.closest('.page-editor, .rich-editor, #parallel-editor, .editor, [contenteditable="true"]')) ||
      editorHint ||
      document.querySelector('.page-editor, .rich-editor');
    let placedNode = null;

    if (span && span.isConnected) {
      const textNode = document.createTextNode(replacement);
      span.replaceWith(textNode);
      placedNode = textNode;
      try {
        textNode.parentNode?.normalize();
      } catch (_) {}
    } else if (editor && rawWordHint) {
      const targetLower = rawWordHint.toLocaleLowerCase('es');
      const liveIssue = Array.from(editor.querySelectorAll('.aegis-spell-issue')).find((elNode) => {
        const w = (elNode.dataset.word || elNode.textContent || '').trim().toLocaleLowerCase('es');
        return w === targetLower;
      });
      if (liveIssue && liveIssue.isConnected) {
        const textNode = document.createTextNode(replacement);
        liveIssue.replaceWith(textNode);
        placedNode = textNode;
        try {
          textNode.parentNode?.normalize();
        } catch (_) {}
      } else {
        const escaped = rawWordHint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'u');
        let nodes = [];
        if (typeof AEGIS_SHARED.collectTextNodes === 'function') {
          nodes = AEGIS_SHARED.collectTextNodes(editor, null);
        } else {
          const w = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
          let cur;
          while ((cur = w.nextNode())) nodes.push(cur);
        }
        for (const node of nodes) {
          if (regex.test(node.nodeValue || '')) {
            node.nodeValue = (node.nodeValue || '').replace(regex, replacement);
            placedNode = node;
            break;
          }
        }
      }
    }

    try {
      const sel = window.getSelection();
      if (sel && editor && placedNode && placedNode.isConnected) {
        const range = document.createRange();
        if (placedNode.nodeType === Node.TEXT_NODE) {
          range.setStart(placedNode, Math.min(replacement.length, placedNode.nodeValue?.length || 0));
        } else {
          range.setStartAfter(placedNode);
        }
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch (_) {}

    if (editor) {
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    try {
      if (typeof window.syncDOMPagesToState === 'function') {
        window.syncDOMPagesToState();
      }
      if (typeof state !== 'undefined' && state?.meta) {
        state.meta.dirty = true;
      }
      if (typeof updateDirtyIndicator === 'function') updateDirtyIndicator();
      if (typeof window.scheduleProjectSave === 'function') {
        window.scheduleProjectSave();
      }
    } catch (_) {}
    try {
      if (typeof AEGIS_SHARED.refreshAllSpellHighlights === 'function') {
        AEGIS_SHARED.refreshAllSpellHighlights();
      }
      if (typeof AEGIS_SHARED.scheduleHudRefresh === 'function') {
        AEGIS_SHARED.scheduleHudRefresh();
      }
    } catch (_) {}
  }

  function openSpellQuickFixPopover(span) {
    let pop = document.getElementById('aegis-spell-popover');
    if (!pop) {
      pop = document.createElement('div');
      pop.id = 'aegis-spell-popover';
      pop.hidden = true;
      pop.addEventListener('mousedown', (e) => {
        // Evita desenfocar el editor o activar blur/rescan antes del click
        e.preventDefault();
        e.stopPropagation();
      });
      document.body.appendChild(pop);
    }

    const editor = span.closest('.page-editor, .rich-editor, #parallel-editor, .editor, [contenteditable="true"]');
    const word = (span.dataset.word || span.textContent || '').trim();
    if (!word) return;
    const suggestions = findSpellSuggestions(word, span);

    pop.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'aegis-spell-pop-head';
    const wordEl = document.createElement('span');
    wordEl.className = 'aegis-spell-pop-word';
    wordEl.textContent = word;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'aegis-spell-pop-action';
    closeBtn.style.flex = '0 0 auto';
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeSpellPopover();
    });
    head.append(wordEl, closeBtn);
    pop.appendChild(head);

    const suggBox = document.createElement('div');
    suggBox.className = 'aegis-spell-pop-suggestions';
    if (suggestions.length > 0) {
      suggestions.forEach((fix) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'aegis-spell-pop-fix';
        btn.textContent = fix;
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          replaceSpellSpanText(span, fix, editor, word);
          closeSpellPopover();
        });
        suggBox.appendChild(btn);
      });
    } else {
      const empty = document.createElement('span');
      empty.style.cssText = 'font-size:11.5px;color:var(--text-muted);';
      empty.textContent = t('spell_no_sugg');
      suggBox.appendChild(empty);
    }
    pop.appendChild(suggBox);

    const actions = document.createElement('div');
    actions.className = 'aegis-spell-pop-actions';
    const ignoreBtn = document.createElement('button');
    ignoreBtn.type = 'button';
    ignoreBtn.className = 'aegis-spell-pop-action';
    ignoreBtn.textContent = t('spell_ignore');
    ignoreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      CUSTOM_IGNORE_WORDS.add(word.toLocaleLowerCase('es'));
      replaceSpellSpanText(span, word, editor, word);
      closeSpellPopover();
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'aegis-spell-pop-action';
    addBtn.textContent = t('spell_add');
    addBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (window.StrataSmartDictionary && typeof window.StrataSmartDictionary.addWord === 'function') {
        try { window.StrataSmartDictionary.addWord(word); } catch (_) {}
      }
      CUSTOM_IGNORE_WORDS.add(word.toLocaleLowerCase('es'));
      replaceSpellSpanText(span, word, editor, word);
      closeSpellPopover();
    });
    actions.append(ignoreBtn, addBtn);
    pop.appendChild(actions);

    const rect = span.getBoundingClientRect();
    pop.hidden = false;
    const popRect = pop.getBoundingClientRect();
    const left = Math.min(Math.max(12, rect.left), window.innerWidth - popRect.width - 12);
    const top =
      rect.bottom + popRect.height + 10 < window.innerHeight
        ? rect.bottom + 6
        : Math.max(12, rect.top - popRect.height - 6);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function setupSpellQuickFix() {
    if (window.__aegisSpellClickBound) return;
    window.__aegisSpellClickBound = true;
    document.addEventListener('click', (e) => {
      if (e.target.closest('#aegis-spell-popover')) return;
      const issue = e.target.closest('.aegis-spell-issue');
      if (issue) {
        e.preventDefault();
        e.stopPropagation();
        openSpellQuickFixPopover(issue);
        return;
      }
      closeSpellPopover();
    }, true);
  }

  function setupZoomControl() {
    if (window.__aegisZoomControlBound) return;
    window.__aegisZoomControlBound = true;

    const getZoomVal = () => {
      const slider = document.getElementById('rb-zoom');
      const parsed = slider ? parseInt(slider.value, 10) : parseInt(document.getElementById('zoom-pct')?.textContent || '100', 10);
      return Number.isFinite(parsed) && parsed >= 50 && parsed <= 220 ? parsed : 100;
    };

    const applySheetZoom = (next) => {
      const clamped = Math.max(50, Math.min(200, Math.round(next / 5) * 5));
      if (typeof changeZoom === 'function') {
        changeZoom(clamped);
      } else {
        const slider = document.getElementById('rb-zoom');
        if (slider) {
          slider.value = String(clamped);
          slider.dispatchEvent(new Event('input', { bubbles: true }));
          slider.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    };

    document.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        if (e.target.closest('#pages-container')) {
          const delta = e.deltaY < 0 ? 5 : -5;
          applySheetZoom(getZoomVal() + delta);
        }
      },
      { passive: false, capture: true }
    );

    document.addEventListener(
      'keydown',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        if (e.key === '+' || e.key === '=' || e.key === '-') {
          e.preventDefault();
          applySheetZoom(getZoomVal() + (e.key === '-' ? -10 : 10));
        } else if (e.key === '0') {
          e.preventDefault();
          applySheetZoom(100);
        }
      },
      true
    );

    const bindZoomReset = () => {
      const pct = document.getElementById('zoom-pct');
      if (pct && !pct.dataset.aegisResetBound) {
        pct.dataset.aegisResetBound = '1';
        pct.title = 'Restablecer zoom a 100%';
        pct.addEventListener('click', () => applySheetZoom(100));
      }
    };
    bindZoomReset();
    setTimeout(bindZoomReset, 400);
  }

  function wrapI18nAndSettings() {
    if (window.StrataI18n && !window.StrataI18n.__aegisWrapped) {
      window.StrataI18n.__aegisWrapped = true;
      if (typeof window.StrataI18n.register === 'function') {
        try {
          window.StrataI18n.register({
            es: EXTRA_I18N.es,
            en: EXTRA_I18N.en
          });
        } catch (_) {}
      }
      const origSetLang = window.StrataI18n.setLanguage?.bind(window.StrataI18n);
      if (origSetLang) {
        window.StrataI18n.setLanguage = (nextLang) => {
          const clean = String(nextLang || 'es').toLowerCase().startsWith('en') ? 'en' : 'es';
          try {
            if (typeof state !== 'undefined' && state?.config) state.config.language = clean;
            localStorage.setItem('strata_language', clean);
          } catch (_) {}
          const out = origSetLang(clean);
          syncAll();
          return out;
        };
      }
    }

    if (typeof window.openSettingsModal === 'function' && !window.openSettingsModal.__aegisWrapped) {
      window.openSettingsModal = function () {
        if (typeof window.__aegisOpenSettings === 'function') {
          window.__aegisOpenSettings();
        }
      };
      window.openSettingsModal.__aegisWrapped = true;
    }
  }

  function syncAnimationsFromShared(explicitMode) {
    const fn = AEGIS_SHARED.applyAnimationsMode || window.__aegisSyncAnimations;
    if (typeof fn === 'function') {
      const mode = explicitMode || (typeof AEGIS_SHARED.getSavedAnimationsMode === 'function' ? AEGIS_SHARED.getSavedAnimationsMode() : 'anim-full');
      fn(mode);
    }
  }

  AEGIS_SHARED.syncRibbon = () => {
    reorganizeRibbonCategories();
    normalizeRibbonSymmetry();
  };

  function syncAll() {
    syncAnimationsFromShared();
    applyPaperMode(getPaperMode());
    syncHomeState();
    upgradeTitlebar();
    compactModulesSwitcher();
    enhanceDocumentProfiles();
    reorganizeRibbonCategories();
    normalizeRibbonSymmetry();
    enhanceAtelierDock(false);
    organizeSettingsPanesIntoCards();
  }

  window.__aegisSyncTranslations = () => {
    syncAnimationsFromShared();
    applyPaperMode(getPaperMode());
    syncHomeState();
    upgradeTitlebar();
    compactModulesSwitcher();
    enhanceDocumentProfiles();
    reorganizeRibbonCategories();
    normalizeRibbonSymmetry();
    enhanceAtelierDock(true);
    organizeSettingsPanesIntoCards();
  };

  window.__aegisApplyStrataPrefs = (prefs = {}) => {
    if (!prefs || typeof prefs !== 'object') return;
    if (prefs.animations) {
      syncAnimationsFromShared(prefs.animations);
    }
    if (prefs.paperMode === 'light' || prefs.paperMode === 'theme') {
      applyPaperMode(prefs.paperMode);
    }
    if (prefs.language) {
      const lang = String(prefs.language).toLowerCase().startsWith('en') ? 'en' : 'es';
      try {
        localStorage.setItem('strata_language', lang);
        if (window.StrataI18n && typeof window.StrataI18n.setLanguage === 'function') {
          window.StrataI18n.setLanguage(lang);
        }
      } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent('aegis:apply-strata-prefs', { detail: prefs }));
    syncAll();
  };

  function compactModulesSwitcher() {
    const titlebar = document.getElementById('titlebar');
    const quickNav = document.getElementById('aegis-quick-app-switch');
    if (!titlebar || !quickNav) return;

    const mk = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = text;
      return node;
    };

    if (!quickNav.dataset.compacted) {
      quickNav.dataset.compacted = '1';
      const origButtons = Array.from(quickNav.querySelectorAll('.aegis-quick-app-btn'));
      quickNav.classList.add('menu-wrap', 'aegis-modules-wrap');

      const trigger = mk('button', 'tb-btn text aegis-modules-trigger');
      trigger.id = 'aegis-modules-trigger';
      trigger.type = 'button';
      trigger.title = 'Cambiar entre módulos de AEGIS manteniendo Strata abierto';
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.setAttribute('aria-expanded', 'false');

      const gridSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      gridSvg.setAttribute('viewBox', '0 0 24 24');
      gridSvg.setAttribute('width', '13');
      gridSvg.setAttribute('height', '13');
      gridSvg.setAttribute('fill', 'none');
      gridSvg.setAttribute('stroke', 'currentColor');
      gridSvg.setAttribute('stroke-width', '2');
      ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'].forEach((d) => {
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', d);
        gridSvg.appendChild(p);
      });
      const lbl = mk('span', '', 'Módulos');
      const chev = mk('span', 'aegis-modules-chev', '▾');
      trigger.append(gridSvg, lbl, chev);

      const menu = mk('div', 'dropdown-menu aegis-modules-menu');
      menu.id = 'aegis-modules-menu';
      menu.setAttribute('role', 'menu');

      const menuLbl = mk('div', 'menu-label', 'Cambiar de espacio');
      menu.appendChild(menuLbl);

      origButtons.forEach((btn) => {
        btn.classList.remove('aegis-quick-app-btn');
        btn.classList.add('aegis-modules-item');
        btn.setAttribute('role', 'menuitem');
        btn.addEventListener('click', () => {
          menu.classList.remove('open');
          trigger.setAttribute('aria-expanded', 'false');
        });
        menu.appendChild(btn);
      });

      const sep = mk('div', 'menu-sep');
      const trashShortcut = mk('button', 'aegis-modules-item');
      trashShortcut.type = 'button';
      trashShortcut.setAttribute('role', 'menuitem');
      trashShortcut.textContent = 'Papelera del proyecto';
      trashShortcut.addEventListener('click', () => {
        menu.classList.remove('open');
        trigger.setAttribute('aria-expanded', 'false');
        document.getElementById('project-trash-button')?.click();
      });
      menu.append(sep, trashShortcut);

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        document.querySelectorAll('#titlebar .dropdown-menu.open').forEach((m) => {
          if (m !== menu) m.classList.remove('open');
        });
        const open = menu.classList.toggle('open');
        trigger.setAttribute('aria-expanded', String(open));
      });

      if (!window.__aegisModulesDocBound) {
        window.__aegisModulesDocBound = true;
        document.addEventListener('click', (e) => {
          if (!e.target.closest('#aegis-quick-app-switch')) {
            const m = document.getElementById('aegis-modules-menu');
            const tr = document.getElementById('aegis-modules-trigger');
            if (m) m.classList.remove('open');
            if (tr) tr.setAttribute('aria-expanded', 'false');
          }
        });
      }

      quickNav.replaceChildren(trigger, menu);
    }
  }

  function enhanceDocumentProfiles() {
    const syncProfileAttr = (profileId) => {
      const clean = ['normal', 'cuento', 'novela', 'paper'].includes(profileId) ? profileId : 'normal';
      if (document.body) document.body.dataset.docProfile = clean;
      const stack = document.getElementById('pages-stack');
      if (stack) stack.dataset.docProfile = clean;
    };

    if (window.StrataDocProfiles && !window.StrataDocProfiles.__aegisWrapped) {
      const origApply = window.StrataDocProfiles.apply;
      window.StrataDocProfiles.apply = function wrappedApply(profileId) {
        const res = origApply.call(this, profileId);
        const sel = document.getElementById('doc-profile-select');
        const resolved = ['normal', 'cuento', 'novela', 'paper'].includes(profileId)
          ? profileId
          : sel?.value || 'normal';
        syncProfileAttr(resolved);
        return res;
      };
      window.StrataDocProfiles.__aegisWrapped = true;
    }

    const sel = document.getElementById('doc-profile-select');
    if (sel) {
      if (!sel.dataset.aegisProfileBound) {
        sel.dataset.aegisProfileBound = '1';
        sel.addEventListener('change', () => syncProfileAttr(sel.value));
      }
      syncProfileAttr(sel.value || 'normal');
    } else if (!document.body?.dataset?.docProfile) {
      syncProfileAttr('normal');
    }
  }

  function bootOverhaul() {
    wrapI18nAndSettings();
    syncAll();
    compactModulesSwitcher();
    enhanceDocumentProfiles();
    setupSpellQuickFix();
    setupZoomControl();

    if (!window.__aegisOverhaulObs) {
      window.__aegisOverhaulObs = true;
      let lastUiMode = document.body.getAttribute('data-strata-ui-mode') || '';
      let lastBodySig = (document.body.className || '').replace(/\baegis-scrolling\b/g, '').trim();
      let bodyObsRaf = 0;
      const bodyObs = new MutationObserver((records) => {
        const nextMode = document.body.getAttribute('data-strata-ui-mode') || '';
        const nextSig = (document.body.className || '').replace(/\baegis-scrolling\b/g, '').trim();
        const hasChildMut = records.some((r) => r.type === 'childList');
        if (!hasChildMut && nextMode === lastUiMode && nextSig === lastBodySig) {
          return;
        }
        lastUiMode = nextMode;
        lastBodySig = nextSig;
        if (bodyObsRaf) return;
        bodyObsRaf = requestAnimationFrame(() => {
          bodyObsRaf = 0;
          syncHomeState();
          enhanceAtelierDock(false);
          if (document.body.getAttribute('data-strata-ui-mode') !== 'atelier') {
            closeAtelierPopover();
          }
        });
      });
      bodyObs.observe(document.body, {
        attributes: true,
        attributeFilter: ['class', 'data-strata-ui-mode'],
        childList: true
      });

      const ribbonEl = document.getElementById('ribbon');
      if (ribbonEl) {
        let ribbonRaf = 0;
        new MutationObserver(() => {
          if (ribbonEl.dataset.aegisReorganizing === '1') return;
          if (ribbonRaf) return;
          ribbonRaf = requestAnimationFrame(() => {
            ribbonRaf = 0;
            reorganizeRibbonCategories();
            normalizeRibbonSymmetry();
          });
        }).observe(ribbonEl, { childList: true });
      }

      const home = document.getElementById('home-screen');
      if (home) {
        new MutationObserver(() => syncHomeState()).observe(home, {
          attributes: true,
          attributeFilter: ['hidden', 'style', 'class', 'aria-hidden']
        });
      }

      const modalSettings = document.getElementById('modal-settings');
      if (modalSettings) {
        new MutationObserver(() => {
          organizeSettingsPanesIntoCards();
          const langSel = document.getElementById('aegis-fusion-lang-select');
          if (langSel) langSel.value = getLang();
        }).observe(modalSettings, { attributes: true, attributeFilter: ['class', 'open', 'style', 'hidden'] });
      }

      window.addEventListener('strata:language', () => setTimeout(syncAll, 20));
      document.addEventListener('click', (e) => {
        const tabBtn = e.target.closest?.('#ribbon-tabs .ribbon-tab, #ribbon-tabs [data-tab]');
        if (tabBtn) {
          const clickedTab = tabBtn.dataset?.tab || '';
          const ribbonEl = document.getElementById('ribbon');
          if (clickedTab && ribbonEl) {
            ribbonEl.dataset.activeTab = clickedTab;
            if (document.body) document.body.dataset.strataRibbonTab = clickedTab;
          }
          setTimeout(() => {
            reorganizeRibbonCategories();
            normalizeRibbonSymmetry();
          }, 15);
        }
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(bootOverhaul, 60));
  } else {
    setTimeout(bootOverhaul, 60);
  }
})();


/* === Expanded Strata Preferences & View Exclusivity Hook === */
(function () {
  function applyExtendedPrefs(prefs) {
    if (!prefs || typeof prefs !== 'object' || typeof state === 'undefined' || !state.config) return;
    let layoutChanged = false;
    let typChanged = false;

    state.config.page = state.config.page || {};
    state.config.editor = state.config.editor || {};
    state.config.autoformat = state.config.autoformat || {};
    state.config.autosave = state.config.autosave || {};
    state.config.dashboard = state.config.dashboard || {};

    if (typeof prefs.autoPagination === 'boolean') {
      state.config.page.auto_pagination = prefs.autoPagination;
      layoutChanged = true;
    }
    if (prefs.defaultMargin && ['narrow', 'normal', 'apa', 'wide'].includes(prefs.defaultMargin)) {
      state.config.page.margin = prefs.defaultMargin;
      if (state.project?.document?.layout) {
        state.project.document.layout.preset = prefs.defaultMargin;
        const marginMap = { narrow: 1.27, normal: 2.5, apa: 2.54, wide: 3.8 };
        const cm = marginMap[prefs.defaultMargin];
        if (cm) state.project.document.layout.margins = { top: cm, right: cm, bottom: cm, left: cm };
      }
      layoutChanged = true;
    }
    if (prefs.defaultPaper && ['a4', 'letter', 'oficio', 'book'].includes(prefs.defaultPaper)) {
      state.config.default_layout = state.config.default_layout || {};
      state.config.default_layout.paper = prefs.defaultPaper;
      if (state.project?.document?.layout) {
        state.project.document.layout.paper = prefs.defaultPaper;
      }
      layoutChanged = true;
    }
    if (prefs.defaultViewMode && ['pages', 'continuous'].includes(prefs.defaultViewMode)) {
      if (state.config.page.view_mode !== 'corkboard') {
        state.config.page.view_mode = prefs.defaultViewMode;
        layoutChanged = true;
      }
    }
    let goalChanged = false;
    if (typeof prefs.paperFont === 'string' && prefs.paperFont.trim()) {
      const cleanFont = prefs.paperFont.trim();
      state.config.editor.font_family = cleanFont;
      state.config.editor.custom_font = true;
      if (state.project?.styles) {
        state.project.styles.fontFamily = cleanFont;
      }
      document.documentElement.style.setProperty('--editor-font', `"${cleanFont}", Georgia, serif`);
      document.documentElement.style.setProperty('--doc-font', cleanFont);
      typChanged = true;
    }
    if (prefs.lineHeight !== undefined && prefs.lineHeight !== null && prefs.lineHeight !== '') {
      const lhNum = Number(prefs.lineHeight);
      if (Number.isFinite(lhNum) && lhNum >= 1.0 && lhNum <= 3.0) {
        state.config.editor.line_height = lhNum;
        document.documentElement.style.setProperty('--editor-lh', String(lhNum));
        document.documentElement.style.setProperty('--doc-line-height', String(lhNum));
        typChanged = true;
      }
    }
    if (typeof prefs.fontSize === 'number' && prefs.fontSize >= 12 && prefs.fontSize <= 24) {
      state.config.editor.font_size = Math.round(prefs.fontSize);
      typChanged = true;
    }
    if (typeof prefs.defaultZoom === 'number' && [80, 90, 100, 110, 125].includes(prefs.defaultZoom)) {
      state.config.editor.zoom = prefs.defaultZoom;
      typChanged = true;
    }
    if (typeof prefs.showHomeOnStartup === 'boolean') {
      state.config.show_home_on_startup = prefs.showHomeOnStartup;
    }
    if (typeof prefs.sanitizePaste === 'boolean') {
      state.config.autoformat.sanitize_paste = prefs.sanitizePaste;
    }
    if (typeof prefs.emDash === 'boolean') {
      state.config.autoformat.em_dash = prefs.emDash;
    }
    if (typeof prefs.sceneDivider === 'boolean') {
      state.config.autoformat.scene_divider = prefs.sceneDivider;
    }
    if (typeof prefs.autosaveEnabled === 'boolean') {
      state.config.autosave.enabled = prefs.autosaveEnabled;
    }
    if (typeof prefs.streakGoalWords === 'number' && prefs.streakGoalWords >= 50 && prefs.streakGoalWords <= 5000) {
      state.config.dashboard.goal_level = 'custom';
      state.config.dashboard.custom_goal_words = Math.round(prefs.streakGoalWords);
      state.config.dashboard.goal = Math.round(prefs.streakGoalWords);
      goalChanged = true;
    }

    if (typChanged) {
      if (typeof applyEditorTypographyVars === 'function') {
        applyEditorTypographyVars();
      }
      const zoomLbl = `${state.config.editor.zoom || 100}%`;
      const zv1 = document.getElementById('zoom-val');
      const zv2 = document.getElementById('aegis-zoom-val');
      if (zv1) zv1.textContent = zoomLbl;
      if (zv2) zv2.textContent = zoomLbl;
    }
    if (layoutChanged) {
      if (typeof renderTopChrome === 'function') {
        renderTopChrome();
      }
      if (typeof renderPagesStack === 'function' && !state.ui?.homeOpen) {
        renderPagesStack();
      }
      window.StrataV8?.applyPageLayout?.();
      window.StrataPagination?.schedule?.(35);
    }
    if (goalChanged) {
      try { window.StrataGoals?.render?.(); } catch (_e) {}
      if (typeof updateStatusBar === 'function') {
        try { updateStatusBar(); } catch (_e) {}
      }
    }
    if (!prefs._fromBoot && typeof scheduleConfigSave === 'function') {
      scheduleConfigSave();
    }
  }

  const prevApply = window.__aegisApplyStrataPrefs;
  window.__aegisApplyStrataPrefs = function (prefs) {
    if (typeof prevApply === 'function') {
      try { prevApply(prefs); } catch (_e) {}
    }
    try { applyExtendedPrefs(prefs); } catch (_e) {}
  };

  if (window.strataDesktop?.aegisStrataPrefs) {
    setTimeout(() => applyExtendedPrefs(window.strataDesktop.aegisStrataPrefs), 120);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('#quick-graph, #quick-timeline, #quick-canvas, #aegis-quick-corkboard');
    if (!btn) return;
    if (btn.id !== 'quick-canvas') window.StrataCanvas?.hide?.();
    if (btn.id !== 'quick-graph' && btn.id !== 'quick-timeline') window.StrataPlanning?.show?.(null);
    if (btn.id !== 'aegis-quick-corkboard' && typeof state !== 'undefined' && state.config?.page?.view_mode === 'corkboard') {
      state.config.page.view_mode = 'pages';
    }
  }, true);

  /* === Live Interactive 10-Step Spotlight Tour Inside Strata Studio === */
  let _strataTourCleanup = null;
  window.__aegisRunStrataTutorial = function (startStep = 0) {
    if (typeof _strataTourCleanup === 'function') _strataTourCleanup();
    const isEn = (document.documentElement.lang || '').startsWith('en') || state?.config?.language === 'en';
    const trS = (es, en) => (isEn ? en : es);

    const openEditorWorkspace = (tabKey, uiMode = '') => {
      const homeEl = document.getElementById('home-screen');
      if (homeEl && !homeEl.hidden && document.body.classList.contains('home-open')) {
        if (typeof window.closeHomeScreen === 'function') window.closeHomeScreen();
        if (document.body.classList.contains('home-open')) {
          document.getElementById('btn-home-resume')?.click();
        }
      }
      if (uiMode) {
        const modeBtn = document.querySelector(`.aegis-ui-mode-btn[data-ui-mode="${uiMode}"]`);
        if (modeBtn && document.body.getAttribute('data-strata-ui-mode') !== uiMode) {
          modeBtn.click();
        }
      } else if (['inicio', 'estructura', 'referencias', 'insertar', 'ver'].includes(tabKey)) {
        if (document.body.getAttribute('data-strata-ui-mode') === 'atelier') {
          document.querySelector('.aegis-ui-mode-btn[data-ui-mode="bento"]')?.click();
        }
      }
      if (tabKey) {
        setTimeout(() => {
          document.querySelector(`#ribbon-tabs [data-tab="${tabKey}"]`)?.click();
        }, 45);
      }
    };

    const steps = [
      {
        id: 'strata-home',
        selector: '#home-screen .home-hero, #home-pane-recent',
        title: trS('1. Inicio Glassmorphic y Proyectos', '1. Glassmorphic Home & Projects'),
        line1: trS('Retoma manuscritos recientes, revisa tu racha y pulsa Continuar escribiendo al abrir.', 'Resume recent manuscripts, check your streak, and click Continue Writing.'),
        line2: trS('Todos tus archivos .strata quedan guardados localmente y listos sin internet.', 'Every .strata file stays saved locally and works completely offline.'),
        prepare: () => { if (typeof window.openHomeScreen === 'function') window.openHomeScreen(); },
      },
      {
        id: 'strata-templates',
        selector: '#home-tab-templates, #btn-home-import-word, #home-nav-bar',
        title: trS('2. Plantillas e Importación de Word', '2. Templates & Word Import'),
        line1: trS('Crea proyectos académicos, novelas o ensayos con plantillas listas o importa documentos .docx.', 'Start academic papers, novels, or essays from templates or import .docx files.'),
        line2: trS('Conserva títulos, párrafos y notas de estructura al traer borradores previos.', 'Preserves headings and paragraphs cleanly when importing drafts.'),
        prepare: () => { if (typeof window.openHomeScreen === 'function') window.openHomeScreen(); },
      },
      {
        id: 'strata-titlebar',
        selector: '#doc-title, #btn-home',
        title: trS('3. Título en Vivo y Regreso a Inicio', '3. Live Document Title & Home'),
        line1: trS('Renombra tu manuscrito al instante desde aquí y vuelve al lanzador cuando necesites.', 'Rename your manuscript inline here and return to project home anytime.'),
        line2: trS('El indicador superior muestra el estado de autoguardado continuo.', 'The top badge confirms live autosave status while you write.'),
        prepare: () => openEditorWorkspace('inicio'),
      },
      {
        id: 'strata-modes',
        selector: '.aegis-ui-mode-pill, #ribbon-tabs',
        title: trS('4. Modos Atelier, Bento y Cinta', '4. Atelier, Bento & Ribbon Modes'),
        line1: trS('Alterna entre Atelier (minimalista), Bento (bloques compactos) o Cinta clásica estilo Word.', 'Switch between minimalist Atelier, grouped Bento cards, or classic Ribbon.'),
        line2: trS('Cada vista conserva todas las herramientas funcionales al alcance de un clic.', 'Every layout preserves full clickable formatting and structure tools.'),
        prepare: () => openEditorWorkspace('inicio'),
      },
      {
        id: 'strata-format',
        selector: '#ribbon, .ribbon-tab[data-tab="inicio"]',
        title: trS('5. Formato Rápido y Atajos tipo Word', '5. Formatting & Word Shortcuts'),
        line1: trS('Usa Negrita (Ctrl+B/N), Cursiva (Ctrl+I/K), Subrayado (Ctrl+U/S), títulos y alineación.', 'Use Bold, Italic, Underline, heading styles, and alignment with Word-like shortcuts.'),
        line2: trS('Las cajas compactas distribuyen fuente, párrafo, edición y vistas sin perder espacio.', 'Compact tool boxes align font, paragraph, review, and quick views symmetrically.'),
        prepare: () => openEditorWorkspace('inicio'),
      },
      {
        id: 'strata-layers-2x3',
        selector: '#ribbon, .ribbon-tab[data-tab="estructura"]',
        title: trS('6. Pestaña "Capas y Estructura" (Grilla 2x3)', '6. "Layers & Structure" 2x3 Grid'),
        line1: trS('Ahora los 6 bloques de Capas y Estructura se reparten en 2 filas equilibradas de 3 columnas.', 'All 6 Layers & Structure groups arrange cleanly into 2 balanced rows of 3.'),
        line2: trS('Separa borradores alternativos, notas beta, pizarra visual y mapa de nodos sin cortes.', 'Organize alternate drafts, beta notes, corkboard, and node maps cleanly.'),
        prepare: () => openEditorWorkspace('estructura'),
      },
      {
        id: 'strata-refs',
        selector: '.ribbon-tab[data-tab="referencias"], #ribbon',
        title: trS('7. Referencias, Citas e Investigación', '7. References, Citations & Notes'),
        line1: trS('Inserta citas al pie, notas vinculadas al texto y elige norma APA, Chicago o MLA.', 'Insert footnotes, anchored research notes, and pick APA, Chicago, or MLA styles.'),
        line2: trS('Conecta fuentes externas sin interrumpir tu redacción principal.', 'Keep sources attached beside paragraphs without breaking flow.'),
        prepare: () => openEditorWorkspace('referencias'),
      },
      {
        id: 'strata-pages',
        selector: '.page, .page-sheet, #pages-host, #editor-scroll',
        title: trS('8. Hoja Real A4 con Saltos Automáticos', '8. Automatic A4 Page Breaks'),
        line1: trS('Al llenar una carilla A4 se genera la página siguiente automáticamente igual que en Word.', 'Filling an A4 page flows seamlessly into a new real sheet automatically like Word.'),
        line2: trS('Puedes ajustar márgenes, tamaño de papel y encabezados en Disposición (Hoja).', 'Adjust margins, sheet size, and typography in Page Setup.'),
        prepare: () => openEditorWorkspace('hoja'),
      },
      {
        id: 'strata-settings',
        selector: '#ribbon, .ribbon-tab[data-tab="insertar"]',
        title: trS('9. Insertar Tablas, Imágenes y Buscar', '9. Insert Tables, Media & Find'),
        line1: trS('Agrega tablas editables, ecuaciones, saltos y citas o usa Buscar y Reemplazar en el texto.', 'Insert editable tables, equations, page breaks, and quotes or run Find & Replace.'),
        line2: trS('Todo se inserta en el cursor manteniendo la maquetación automática de hojas.', 'Everything inserts cleanly at the cursor while keeping A4 page pagination intact.'),
        prepare: () => openEditorWorkspace('insertar'),
      },
      {
        selector: '.panel-toggles, #titlebar',
        title: trS('10. Paneles Laterales Wiki, Capas y Rayos X', '10. Wiki, Layers & X-Ray Side Panels'),
        line1: trS('Activa aquí tus paneles laterales de Capas y Fichas Wiki sin salir de tu página actual.', 'Toggle Chapters, Layers, and integrated Wiki reference cards right alongside your page.'),
        line2: trS('En la pestaña Ver puedes activar Rayos X de escena y Pantalla Dividida.', 'Under the View tab you can toggle Scene X-Ray and Split Reading Pane.'),
        prepare: () => openEditorWorkspace('ver'),
      },
      {
        selector: '#aegis-settings-btn, #btn-settings, #titlebar',
        title: trS('11. Ajustes de Escritura, Exportación y Racha', '11. Settings, Export & Streak'),
        line1: trS('Configura objetivo diario de palabras, modo máquina de escribir, guion largo y copias.', 'Tune daily word targets, typewriter scroll, smart em-dash, and backup behavior.'),
        line2: trS('Tu racha de escritura se actualiza automáticamente en tiempo real mientras redactas.', 'Your daily writing streak updates live as you write.'),
        prepare: () => openEditorWorkspace('inicio'),
      },
      {
        id: 'strata-back',
        selector: '#aegis-hub-back-btn, #aegis-quick-app-switch',
        title: trS('12. Salto Instantáneo a AEGIS (Ctrl+Tab)', '12. Instant Switch Back (Ctrl+Tab)'),
        line1: trS('Pulsa Ctrl + Tab o el botón Hub AEGIS para volver a Finanzas, Wiki o Agenda sin cerrar Strata.', 'Press Ctrl + Tab or Hub AEGIS to jump back without closing your draft.'),
        line2: trS('Tu manuscrito permanece vivo en memoria para retomar justo donde quedaste.', 'Your open manuscript remains live so you can jump back instantly anytime.'),
        prepare: () => openEditorWorkspace('inicio'),
      },
    ];

    let idx = Math.max(0, Math.min(steps.length - 1, Number(startStep) || 0));
    const overlay = document.createElement('div');
    overlay.id = 'aegis-strata-spotlight';
    overlay.className = 'aegis-strata-spotlight-overlay';
    const ring = document.createElement('div');
    ring.className = 'aegis-strata-spotlight-ring';
    const card = document.createElement('div');
    card.className = 'aegis-strata-spotlight-card';
    overlay.append(ring, card);
    document.body.appendChild(overlay);

    let disposed = false;
    const closeTour = (returnToAegis = false) => {
      if (disposed) return;
      disposed = true;
      overlay.remove();
      _strataTourCleanup = null;
      if (returnToAegis) {
        if (typeof window.__aegisSwitchApp === 'function') {
          window.__aegisSwitchApp('hub', '');
        } else if (typeof window.pyBridge?.switchAegisApp === 'function') {
          window.pyBridge.switchAegisApp('hub', '');
        } else if (typeof window.__aegisReturnToHub === 'function') {
          window.__aegisReturnToHub();
        } else if (typeof window.pyBridge?.returnToHub === 'function') {
          window.pyBridge.returnToHub();
        }
      }
    };
    _strataTourCleanup = () => closeTour(false);

    const rectsOverlap = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    const place = (targetEl) => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 14;
      const gap = 16;
      card.style.width = '';
      card.style.maxWidth = '';
      if (targetEl) {
        const r = targetEl.getBoundingClientRect();
        if (r.width > 10 && r.height > 10) {
          const pad = 8;
          const rb = {
            left: Math.max(6, r.left - pad),
            top: Math.max(6, r.top - pad),
            width: Math.min(vw - 12, r.width + pad * 2),
            height: Math.min(vh - 12, r.height + pad * 2),
          };
          rb.right = rb.left + rb.width;
          rb.bottom = rb.top + rb.height;
          ring.style.display = 'block';
          ring.style.left = `${Math.round(rb.left)}px`;
          ring.style.top = `${Math.round(rb.top)}px`;
          ring.style.width = `${Math.round(rb.width)}px`;
          ring.style.height = `${Math.round(rb.height)}px`;

          let cr = card.getBoundingClientRect();
          let cw = Math.ceil(cr.width || 400);
          let ch = Math.ceil(cr.height || 230);
          const leftGutter = Math.floor(rb.left - gap - margin);
          const rightGutter = Math.floor(vw - rb.right - gap - margin);
          const fitsNormally =
            rb.top - ch - gap >= margin ||
            rb.bottom + gap + ch <= vh - margin ||
            leftGutter >= cw ||
            rightGutter >= cw;
          if (!fitsNormally && Math.max(leftGutter, rightGutter) >= 245) {
            const fitW = Math.min(340, Math.max(leftGutter, rightGutter));
            card.style.width = `${fitW}px`;
            card.style.maxWidth = `${fitW}px`;
            cr = card.getBoundingClientRect();
            cw = Math.ceil(cr.width || fitW);
            ch = Math.ceil(cr.height || 250);
          }

          const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
          const belowCands = [
            { left: clamp(rb.left + (rb.width - cw) * 0.5, margin, vw - cw - margin), top: rb.bottom + gap },
            { left: clamp(rb.left, margin, vw - cw - margin), top: rb.bottom + gap },
            { left: clamp(rb.right - cw, margin, vw - cw - margin), top: rb.bottom + gap },
          ];
          const sideCands = [
            { left: rb.right + gap, top: clamp(rb.top, margin, vh - ch - margin) },
            { left: rb.left - cw - gap, top: clamp(rb.top, margin, vh - ch - margin) },
          ];
          const cands = [
            ...(rb.top < 75 ? belowCands : []),
            ...sideCands,
            ...(rb.top >= 75 ? belowCands : []),
            { left: clamp(rb.left + (rb.width - cw) * 0.5, margin, vw - cw - margin), top: rb.top - ch - gap },
            { left: margin, top: rb.bottom + gap },
            { left: vw - cw - margin, top: rb.bottom + gap },
            { left: margin, top: margin },
            { left: vw - cw - margin, top: vh - ch - margin },
            { left: margin, top: vh - ch - margin },
          ];
          const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          let best = null;
          let bestArea = Infinity;
          for (const c of cands) {
            if (c.left < margin || c.top < margin || c.left + cw > vw - margin || c.top + ch > vh - margin) continue;
            const box = { left: c.left, top: c.top, right: c.left + cw, bottom: c.top + ch };
            const area = overlap(box, rb);
            if (area < bestArea) {
              bestArea = area;
              best = c;
              if (area === 0) break;
            }
          }
          if (!best) best = { left: margin, top: vh - ch - margin };
          card.style.left = `${Math.round(best.left)}px`;
          card.style.top = `${Math.round(best.top)}px`;
          return;
        }
      }
      ring.style.display = 'none';
      const cw = Math.min(400, vw - 28);
      card.style.left = `${Math.round((vw - cw) / 2)}px`;
      card.style.top = `${Math.max(40, Math.round((vh - 230) / 2))}px`;
    };

    const renderStep = () => {
      if (disposed) return;
      const cur = steps[idx];
      try { cur.prepare?.(); } catch (_e) {}

      card.replaceChildren();
      const head = document.createElement('div');
      head.className = 'aegis-strata-spotlight-head';
      const badge = document.createElement('span');
      badge.className = 'aegis-strata-spotlight-badge';
      badge.textContent = `Strata · ${idx + 1} / ${steps.length}`;
      const backAegis = document.createElement('button');
      backAegis.type = 'button';
      backAegis.className = 'aegis-strata-spot-btn ghost';
      backAegis.textContent = trS('← Volver a AEGIS', '← Back to AEGIS');
      backAegis.addEventListener('click', () => closeTour(true));
      head.append(badge, backAegis);

      const title = document.createElement('h3');
      title.className = 'aegis-strata-spotlight-title';
      title.textContent = cur.title;

      const p1 = document.createElement('p');
      p1.className = 'aegis-strata-spotlight-line';
      p1.textContent = cur.line1;
      const p2 = document.createElement('p');
      p2.className = 'aegis-strata-spotlight-line';
      p2.textContent = cur.line2;

      const foot = document.createElement('div');
      foot.className = 'aegis-strata-spotlight-foot';
      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'aegis-strata-spot-btn ghost';
      prevBtn.textContent = trS('Anterior', 'Back');
      prevBtn.disabled = idx === 0;
      prevBtn.addEventListener('click', () => {
        if (idx > 0) { idx -= 1; renderStep(); }
      });
      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.className = 'aegis-strata-spot-btn primary';
      nextBtn.textContent = idx === steps.length - 1 ? trS('Finalizar tour', 'Finish Tour') : trS('Siguiente', 'Next');
      nextBtn.addEventListener('click', () => {
        if (idx < steps.length - 1) { idx += 1; renderStep(); }
        else closeTour(false);
      });
      foot.append(prevBtn, nextBtn);

      card.append(head, title, p1, p2, foot);

      const syncTarget = () => {
        if (disposed) return;
        const sels = cur.selector.split(',').map((s) => s.trim()).filter(Boolean);
        let match = null;
        for (const s of sels) {
          const elNode = document.querySelector(s);
          if (elNode) {
            const r = elNode.getBoundingClientRect();
            if (r.width > 10 && r.height > 10) { match = elNode; break; }
          }
        }
        place(match);
      };
      setTimeout(syncTarget, 90);
      setTimeout(syncTarget, 260);
    };

    renderStep();
  };
})();


/* ==========================================================================
   AEGIS STRATA CLOUD SESSION, FRIENDS & REALTIME COLLABORATION BRIDGE
   ========================================================================== */
(() => {
  if (window.__aegisCollabControllerMounted) return;
  window.__aegisCollabControllerMounted = true;

  const collabState = {
    session: (window.__aegisCloudSession && typeof window.__aegisCloudSession === 'object')
      ? window.__aegisCloudSession
      : { authenticated: false, user: null, access_token: '', plan_tier: 'free', supabase_url: '', supabase_anon_key: '' },
    docId: '',
    accessMode: 'read_only',
    revision: 0,
    lastSyncedDigest: '',
    lastLocalEditAt: 0,
    ws: null,
    heartbeatTimer: null,
    pollTimer: null,
    syncBusy: false,
    modalEl: null,
  };

  function trC(es, en) {
    const lang = String(window.StrataI18n?.language || document.documentElement?.lang || 'es').toLowerCase();
    return lang.startsWith('en') ? en : es;
  }

  function cEl(tag, className, textVal) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (textVal !== undefined && textVal !== null) node.textContent = String(textVal);
    return node;
  }

  async function apiCloudPost(path, body = {}) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    return await res.json();
  }

  async function apiCloudGet(path) {
    const res = await fetch(path, { cache: 'no-store' });
    return await res.json();
  }

  function getCurrentProjectObject() {
    try {
      if (typeof window.__strataSnapshot === 'function') {
        const parsed = JSON.parse(window.__strataSnapshot() || '{}');
        if (parsed && parsed.project) return parsed.project;
      }
    } catch (_e) {}
    try {
      if (typeof buildProjectPayload === 'function') {
        return buildProjectPayload();
      }
    } catch (_e) {}
    if (typeof state !== 'undefined' && state?.project) {
      return state.project;
    }
    return { document: { title: 'Documento Strata', sheets: [] } };
  }

  function computeProjectDigest(projObj) {
    try {
      const sheets = projObj?.document?.sheets || [];
      return JSON.stringify({
        t: projObj?.document?.title || '',
        s: sheets.map((s) => ({ id: s?.id, title: s?.title, pages: s?.pages })),
      });
    } catch (_e) {
      return '';
    }
  }

  function setEditorsReadOnly(readOnly) {
    document.querySelectorAll('#pages-stack .page-editor').forEach((ed) => {
      if (readOnly) {
        ed.setAttribute('contenteditable', 'false');
        ed.dataset.aegisReadonly = '1';
      } else if (ed.dataset.aegisReadonly === '1') {
        ed.setAttribute('contenteditable', 'true');
        delete ed.dataset.aegisReadonly;
      }
    });
  }

  function applyRemoteProject(docRecord) {
    if (!docRecord || typeof docRecord !== 'object') return;
    const payload = docRecord.doc_payload && typeof docRecord.doc_payload === 'object' ? docRecord.doc_payload : docRecord;
    const projectObj = (payload.project && typeof payload.project === 'object') ? payload.project : payload;
    if (!projectObj || !projectObj.document) return;

    const activeSheetId = typeof state !== 'undefined' ? state?.project?.document?.active_sheet_id : null;
    const recentlyTyped = Date.now() - collabState.lastLocalEditAt < 1100;
    try {
      if (typeof applyProjectObject === 'function') {
        if (recentlyTyped && typeof state !== 'undefined' && state?.project?.document?.sheets && Array.isArray(projectObj.document.sheets)) {
          const localActive = state.project.document.sheets.find((s) => s.id === activeSheetId);
          if (localActive) {
            projectObj.document.sheets = projectObj.document.sheets.map((s) => (s.id === activeSheetId ? localActive : s));
            projectObj.document.active_sheet_id = activeSheetId;
          }
        }
        applyProjectObject(projectObj);
        if (typeof closeHomeScreen === 'function') closeHomeScreen();
        if (typeof renderAll === 'function') renderAll(true);
      }
    } catch (_e) {}
    collabState.revision = Number(docRecord.revision || collabState.revision || 1);
    collabState.lastSyncedDigest = computeProjectDigest(getCurrentProjectObject());
    setEditorsReadOnly(collabState.accessMode !== 'edit');
    updateCloudTopbarPill();
  }

  function stopLiveCollab() {
    if (collabState.heartbeatTimer) {
      clearInterval(collabState.heartbeatTimer);
      collabState.heartbeatTimer = null;
    }
    if (collabState.pollTimer) {
      clearInterval(collabState.pollTimer);
      collabState.pollTimer = null;
    }
    if (collabState.ws) {
      try { collabState.ws.close(); } catch (_e) {}
      collabState.ws = null;
    }
    collabState.docId = '';
    collabState.revision = 0;
    collabState.accessMode = 'read_only';
    setEditorsReadOnly(false);
    updateCloudTopbarPill();
  }

  async function pushOrPullCollab(forcePush = false) {
    if (!collabState.docId || !collabState.session?.authenticated || collabState.syncBusy) return;
    collabState.syncBusy = true;
    try {
      const proj = getCurrentProjectObject();
      const digest = computeProjectDigest(proj);
      const changedLocally = collabState.accessMode === 'edit' && (forcePush || (digest && digest !== collabState.lastSyncedDigest));
      const res = await apiCloudPost('/api/cloud/collab-sync', {
        id: collabState.docId,
        base_revision: collabState.revision || 1,
        title: proj?.document?.title || 'Documento Strata',
        doc_payload: changedLocally ? { version: 1, project: proj, document: proj.document } : null,
        cursor: { sheet_id: proj?.document?.active_sheet_id || 'sheet_1' },
      });
      if (res && res.ok && res.document) {
        const remoteRev = Number(res.revision || res.document.revision || collabState.revision);
        if (remoteRev > collabState.revision || res.conflict_merged) {
          applyRemoteProject(res.document);
        } else {
          collabState.revision = remoteRev;
          if (changedLocally) collabState.lastSyncedDigest = digest;
        }
      }
    } catch (_e) {
    } finally {
      collabState.syncBusy = false;
    }
  }

  function startRealtimeChannel(docId) {
    const sess = collabState.session;
    if (collabState.heartbeatTimer) {
      clearInterval(collabState.heartbeatTimer);
      collabState.heartbeatTimer = null;
    }
    if (collabState.pollTimer) {
      clearInterval(collabState.pollTimer);
      collabState.pollTimer = null;
    }
    if (collabState.ws) {
      try { collabState.ws.close(); } catch (_e) {}
      collabState.ws = null;
    }
    if (!docId || !sess?.authenticated) return;

    const supaUrl = String(sess.supabase_url || '').trim();
    const anonKey = String(sess.supabase_anon_key || '').trim();
    if (supaUrl && anonKey) {
      try {
        const host = new URL(supaUrl).host;
        const wsUrl = `wss://${host}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
        const ws = new WebSocket(wsUrl);
        let refCounter = 1;
        const topic = 'realtime:public:shared_strata_docs';
        ws.addEventListener('open', () => {
          const joinPayload = {
            config: {
              broadcast: { self: false },
              presence: { key: sess.user?.id || '' },
              postgres_changes: [
                {
                  event: 'UPDATE',
                  schema: 'public',
                  table: 'shared_strata_docs',
                  filter: `id=eq.${docId}`,
                },
              ],
            },
          };
          if (sess.access_token) {
            joinPayload.access_token = sess.access_token;
          }
          ws.send(JSON.stringify({ topic, event: 'phx_join', payload: joinPayload, ref: String(refCounter++) }));
          if (sess.access_token) {
            ws.send(JSON.stringify({ topic, event: 'access_token', payload: { access_token: sess.access_token }, ref: String(refCounter++) }));
          }
          collabState.heartbeatTimer = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(refCounter++) }));
            }
          }, 25000);
        });
        ws.addEventListener('message', (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            const record = msg?.payload?.data?.record;
            if (msg?.event === 'postgres_changes' && record && record.id === docId) {
              if (record.last_editor_id !== sess.user?.id) {
                pushOrPullCollab(false);
              }
            }
          } catch (_e) {}
        });
        collabState.ws = ws;
      } catch (_e) {}
    }

    collabState.pollTimer = setInterval(() => {
      pushOrPullCollab(false);
    }, 2500);
  }

  function updateCloudTopbarPill() {
    const tbRight = document.querySelector('#titlebar .tb-right');
    if (!tbRight) return;
    const winControls = tbRight.querySelector('.win-controls');

    let pill = document.getElementById('aegis-cloud-pill');
    if (!pill) {
      pill = cEl('button', 'aegis-cloud-pill');
      pill.type = 'button';
      pill.id = 'aegis-cloud-pill';
      pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (collabState.session?.authenticated) {
          openStrataCollabModal();
        } else if (typeof window.__aegisOpenSettings === 'function') {
          window.__aegisOpenSettings();
        }
      });
      if (winControls && winControls.parentNode === tbRight) tbRight.insertBefore(pill, winControls);
      else tbRight.appendChild(pill);
    }

    let collabBtn = document.getElementById('aegis-collab-btn');
    if (!collabBtn) {
      collabBtn = cEl('button', 'aegis-collab-btn');
      collabBtn.type = 'button';
      collabBtn.id = 'aegis-collab-btn';
      collabBtn.title = trC('Amigos y Colaboración en Vivo (.strata)', 'Friends & Live Collaboration (.strata)');
      collabBtn.textContent = trC('Colab.', 'Collab');
      collabBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openStrataCollabModal();
      });
      if (winControls && winControls.parentNode === tbRight) tbRight.insertBefore(collabBtn, winControls);
      else tbRight.appendChild(collabBtn);
    }

    const sess = collabState.session || {};
    if (sess.authenticated && sess.user) {
      const tier = String(sess.plan_tier || sess.user.plan_tier || 'free').toUpperCase();
      const label = sess.user.name || sess.user.email || 'Usuario';
      const liveTag = collabState.docId ? ` · LIVE rev ${collabState.revision || 1}` : '';
      pill.textContent = `${label} · ${tier}${liveTag}`;
      pill.dataset.authenticated = 'true';
      pill.dataset.planTier = String(sess.plan_tier || 'free');
      pill.title = `${sess.user.email || ''} (${sess.user.friend_code || ''})`;
    } else {
      pill.textContent = trC('Local', 'Local');
      pill.dataset.authenticated = 'false';
      pill.dataset.planTier = 'free';
      pill.title = trC('Inicia sesión desde AEGIS -> Cuenta y Nube', 'Sign in via AEGIS -> Account & Cloud');
    }
  }

  function closeCollabModal() {
    if (collabState.modalEl) {
      collabState.modalEl.remove();
      collabState.modalEl = null;
    }
  }

  async function openStrataCollabModal() {
    closeCollabModal();
    const overlay = cEl('div', 'aegis-collab-overlay');
    overlay.id = 'aegis-collab-modal';
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeCollabModal();
    });
    const dialog = cEl('div', 'aegis-collab-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');

    const header = cEl('div', 'aegis-collab-head');
    const titleEl = cEl('h3', '', trC('Amigos y Colaboración .strata en Vivo', 'Friends & Live .strata Collaboration'));
    const closeBtn = cEl('button', 'aegis-collab-close', '×');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', closeCollabModal);
    header.append(titleEl, closeBtn);

    const body = cEl('div', 'aegis-collab-body');
    dialog.append(header, body);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
    collabState.modalEl = overlay;

    const renderBody = async () => {
      body.replaceChildren();
      const sess = collabState.session || {};
      if (!sess.authenticated || !sess.user) {
        const p = cEl('p', 'aegis-collab-muted', trC('Inicia sesión en AEGIS (Ajustes -> Cuenta y Nube) para ver tu lista de amigos y colaborar en documentos .strata.', 'Sign in via AEGIS (Settings -> Account & Cloud) to see your friends list and collaborate on .strata documents.'));
        const loginBtn = cEl('button', 'aegis-collab-btn-primary', trC('Ir a Cuenta y Nube', 'Open Account & Cloud'));
        loginBtn.type = 'button';
        loginBtn.addEventListener('click', () => {
          closeCollabModal();
          if (typeof window.__aegisOpenSettings === 'function') window.__aegisOpenSettings();
        });
        body.append(p, loginBtn);
        return;
      }

      const loading = cEl('p', 'aegis-collab-muted', trC('Cargando amigos y documentos compartidos...', 'Loading friends and shared documents...'));
      body.appendChild(loading);

      let friendsRes = { ok: false, friends: [], incoming_requests: [], my_code: sess.user.friend_code || '' };
      let sharedRes = { ok: false, documents: [] };
      try {
        [friendsRes, sharedRes] = await Promise.all([
          apiCloudPost('/api/cloud/friends', { op: 'snapshot' }),
          apiCloudPost('/api/cloud/shared-list', {}),
        ]);
      } catch (_e) {}

      body.replaceChildren();

      const myCode = friendsRes.my_code || sess.user.friend_code || '#AEGIS-0000';
      const statusCard = cEl('div', 'aegis-collab-card');
      statusCard.append(
        cEl('strong', '', `${sess.user.name || sess.user.email} (${myCode}) · ${String(sess.plan_tier || 'free').toUpperCase()}`),
        cEl('div', 'aegis-collab-muted', collabState.docId
          ? `${trC('Colaboración activa', 'Live session')}: ${collabState.docId} · ${collabState.accessMode === 'edit' ? trC('Edición en vivo', 'Live edit') : trC('Solo lectura', 'Read only')} · rev ${collabState.revision}`
          : trC('Ningún documento compartido activo en esta vista.', 'No shared document currently bound to this editor.'))
      );
      if (collabState.docId) {
        const stopBtn = cEl('button', 'aegis-collab-btn-ghost', trC('Desconectar sesión en vivo', 'Disconnect live sync'));
        stopBtn.type = 'button';
        stopBtn.addEventListener('click', () => {
          stopLiveCollab();
          renderBody();
        });
        statusCard.appendChild(stopBtn);
      }
      body.appendChild(statusCard);

      const addRow = cEl('div', 'aegis-collab-card');
      const addLabel = cEl('div', 'aegis-collab-subhead', trC('Agregar amigo (#AEGIS-XXXX o correo)', 'Add friend (#AEGIS-XXXX or email)'));
      const addInputRow = cEl('div', 'aegis-collab-row');
      const addIn = document.createElement('input');
      addIn.type = 'text';
      addIn.className = 'aegis-collab-input';
      addIn.placeholder = '#AEGIS-XXXX / correo@ejemplo.com';
      const addBtn = cEl('button', 'aegis-collab-btn-primary', trC('Enviar', 'Send'));
      addBtn.type = 'button';
      addBtn.addEventListener('click', async () => {
        const q = addIn.value.trim();
        if (!q) return;
        addBtn.disabled = true;
        try {
          const r = await apiCloudPost('/api/cloud/friends', { op: 'request', query: q });
          if (r?.ok) {
            if (typeof showToast === 'function') showToast(trC('Solicitud enviada.', 'Request sent.'));
            renderBody();
          } else if (typeof showToast === 'function') {
            showToast(r?.error || 'Error');
          }
        } finally {
          addBtn.disabled = false;
        }
      });
      addInputRow.append(addIn, addBtn);
      addRow.append(addLabel, addInputRow);
      body.appendChild(addRow);

      const shareCard = cEl('div', 'aegis-collab-card');
      shareCard.appendChild(cEl('div', 'aegis-collab-subhead', trC('Compartir documento actual con un amigo', 'Share current document with a friend')));
      const friends = Array.isArray(friendsRes.friends) ? friendsRes.friends : [];
      if (friends.length === 0) {
        shareCard.appendChild(cEl('p', 'aegis-collab-muted', trC('Agrega o acepta un amigo para compartir en vivo.', 'Add or accept a friend to share live.')));
      } else {
        const row = cEl('div', 'aegis-collab-row');
        const selFriend = document.createElement('select');
        selFriend.className = 'aegis-collab-input';
        friends.forEach((f) => {
          const opt = document.createElement('option');
          opt.value = f.id || f.user_id || '';
          opt.textContent = `${f.display_name || f.email || 'Amigo'} (${f.friend_code || ''})`;
          selFriend.appendChild(opt);
        });
        const selMode = document.createElement('select');
        selMode.className = 'aegis-collab-input';
        selMode.innerHTML = '';
        const optRo = document.createElement('option');
        optRo.value = 'read_only';
        optRo.textContent = trC('Solo lectura', 'Read only');
        const optEd = document.createElement('option');
        optEd.value = 'edit';
        optEd.textContent = trC('Edición en vivo', 'Live edit');
        selMode.append(optRo, optEd);

        const shareBtn = cEl('button', 'aegis-collab-btn-primary', trC('Compartir ahora', 'Share now'));
        shareBtn.type = 'button';
        shareBtn.addEventListener('click', async () => {
          const proj = getCurrentProjectObject();
          shareBtn.disabled = true;
          try {
            const res = await apiCloudPost('/api/cloud/share-friend', {
              friend_id: selFriend.value,
              access_mode: selMode.value,
              title: proj?.document?.title || 'Documento Strata',
              doc_id: collabState.docId || null,
              doc_payload: { version: 1, project: proj, document: proj.document },
            });
            if (res?.ok && res.id) {
              collabState.docId = res.id;
              collabState.accessMode = selMode.value;
              collabState.revision = Number(res.shared?.revision || 1);
              collabState.lastSyncedDigest = computeProjectDigest(proj);
              startRealtimeChannel(res.id);
              updateCloudTopbarPill();
              if (typeof showToast === 'function') showToast(trC('Documento compartido y sincronizado en vivo.', 'Document shared with live sync active.'));
              renderBody();
            } else if (typeof showToast === 'function') {
              showToast(res?.error || 'Error al compartir');
            }
          } finally {
            shareBtn.disabled = false;
          }
        });
        row.append(selFriend, selMode, shareBtn);
        shareCard.appendChild(row);
      }
      body.appendChild(shareCard);

      const docsCard = cEl('div', 'aegis-collab-card');
      docsCard.appendChild(cEl('div', 'aegis-collab-subhead', trC('Documentos compartidos (.strata)', 'Shared documents (.strata)')));
      const docs = Array.isArray(sharedRes.documents) ? sharedRes.documents : [];
      if (docs.length === 0) {
        docsCard.appendChild(cEl('p', 'aegis-collab-muted', trC('No hay documentos compartidos todavía.', 'No shared documents yet.')));
      } else {
        docs.forEach((doc) => {
          const dRow = cEl('div', 'aegis-collab-doc-item');
          const info = cEl('div');
          info.append(
            cEl('strong', '', doc.title || 'Documento Strata'),
            cEl('div', 'aegis-collab-muted', `${doc.access_mode === 'edit' ? trC('Edición en vivo', 'Live edit') : trC('Solo lectura', 'Read only')} · rev ${doc.revision || 1} · ${doc.last_editor_name || ''}`)
          );
          const openBtn = cEl('button', 'aegis-collab-btn-primary', trC('Abrir en vivo', 'Open live'));
          openBtn.type = 'button';
          openBtn.addEventListener('click', async () => {
            openBtn.disabled = true;
            try {
              const fetched = await apiCloudPost('/api/cloud/shared-get', { id: doc.id });
              if (fetched?.ok && fetched.document) {
                const isOwner = doc.owner_id === sess.user.id;
                const myRole = (doc.collaborator_roles && doc.collaborator_roles[sess.user.id]) || doc.access_mode || 'read_only';
                collabState.docId = doc.id;
                collabState.accessMode = (isOwner || myRole === 'edit') ? 'edit' : 'read_only';
                applyRemoteProject(fetched.document);
                startRealtimeChannel(doc.id);
                closeCollabModal();
                if (typeof showToast === 'function') showToast(trC(`Abierto: ${doc.title || 'Documento'}`, `Opened: ${doc.title || 'Document'}`));
              } else if (typeof showToast === 'function') {
                showToast(fetched?.error || 'Error');
              }
            } finally {
              openBtn.disabled = false;
            }
          });
          dRow.append(info, openBtn);
          docsCard.appendChild(dRow);
        });
      }
      body.appendChild(docsCard);
    };

    await renderBody();
  }

  window.__aegisInjectCloudSession = (payload) => {
    const next = payload && typeof payload === 'object'
      ? payload
      : { authenticated: false, user: null, access_token: '', plan_tier: 'free', supabase_url: '', supabase_anon_key: '' };
    const prevUid = collabState.session?.user?.id || '';
    const nextUid = next.user?.id || '';
    collabState.session = next;
    window.__aegisCloudSession = next;
    if (!next.authenticated || (prevUid && nextUid && prevUid !== nextUid)) {
      stopLiveCollab();
    }
    updateCloudTopbarPill();
  };

  window.addEventListener('input', (e) => {
    if (e.target && e.target.closest && e.target.closest('#pages-stack .page-editor')) {
      collabState.lastLocalEditAt = Date.now();
    }
  });

  const bootCloudBridge = async () => {
    updateCloudTopbarPill();
    try {
      const res = await apiCloudGet('/api/cloud/session');
      if (res && typeof res === 'object' && 'authenticated' in res) {
        window.__aegisInjectCloudSession(res);
      }
    } catch (_e) {}
  };

  let _strataCtrlAltChordArmed = false;
  window.addEventListener('keydown', (e) => {
    const isAltGr = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
    const code = String(e.code || '');
    const keyLower = String(e.key || '').toLowerCase();
    if ((e.key === 'Control' || e.key === 'Alt') && e.ctrlKey && e.altKey && !e.metaKey && !isAltGr && code !== 'AltRight') {
      _strataCtrlAltChordArmed = true;
    } else if (e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Shift') {
      _strataCtrlAltChordArmed = false;
    }
    const isToggle =
      (e.ctrlKey && !e.metaKey && !isAltGr && (e.key === 'Tab' || (e.altKey && keyLower === 's'))) ||
      (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '`' || e.code === 'Backquote'));
    if (isToggle) {
      _strataCtrlAltChordArmed = false;
      e.preventDefault();
      e.stopPropagation();
      try {
        if (typeof window.pyBridge?.quickToggleAegis === 'function') {
          window.pyBridge.quickToggleAegis();
        } else if (typeof window.pyBridge?.returnToHub === 'function') {
          window.pyBridge.returnToHub();
        }
      } catch (_err) {}
    }
  }, true);

  window.addEventListener('keyup', (e) => {
    if ((e.key === 'Control' || e.key === 'Alt') && _strataCtrlAltChordArmed) {
      _strataCtrlAltChordArmed = false;
      const isAltGr = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
      if (!isAltGr && e.code !== 'AltRight') {
        e.preventDefault();
        try {
          if (typeof window.pyBridge?.quickToggleAegis === 'function') {
            window.pyBridge.quickToggleAegis();
          } else if (typeof window.pyBridge?.returnToHub === 'function') {
            window.pyBridge.returnToHub();
          }
        } catch (_err) {}
      }
    }
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(bootCloudBridge, 120), { once: true });
  } else {
    setTimeout(bootCloudBridge, 120);
  }
})();
