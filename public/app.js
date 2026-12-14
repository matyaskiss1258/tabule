/* ============================================================
   Odjezdová tabule – zobrazení živých odjezdů ze Správy železnic
   ============================================================ */
(function () {
  'use strict';

  const POLL_MS = 1000;
  /* na tabuli patří jen několik nejbližších spojů – ne celý seznam stanice */
  const MAX_ROWS = 10;
  /* velká stanice (Praha, Brno, Ostrava…) má spojů dost, proto jich ukáže víc */
  const MAX_ROWS_BIG = 14;
  /* když SŽ pro stanici posílá aspoň tolik spojů, bereme ji jako velkou */
  const BIG_STATION_ROWS = 16;
  /* výpadek se hlásí až po minutě bez dobrých dat – kratší výpadky jsou běžné */
  const QUIET_MS = 60 * 1000;
  /* kiosk: po chvíli nečinnosti zmizí kurzor myši */
  const CURSOR_IDLE_MS = 3000;
  /* volba z hlavního menu: plynulý posun řádků (FLIP) jde vypnout na slabším počítači;
     dokud si uživatel nevybere sám, řídí se systémovým nastavením „omezit pohyb“ */
  const ANIM_KEY = 'cdTabule.anim.v1';
  /* číslo vydání na GitHubu – musí sedět s tagem release */
     const APP_RELEASE = '1.4.3';
  /* build frontendu – musí sedět s VERSION v sw.js a s ?v= v index.html */
     const APP_BUILD = 'v73';
  /* soubor s verzí na serveru – podle něj tabule pozná, že běží starý build */
  const VERSION_URL = 'version.json';
  const VERSION_CHECK_MS = 5 * 60 * 1000;
  const UPDATE_RELOAD_KEY = 'cdTabule.updateReload.v1';
  /* nastavení, které si uživatel volí v menu (oblíbené, střídání, ztlumení) */
  const SETTINGS_KEY = 'cdTabule.settings.v2';
  const STATIONS_KEY = 'cdTabule.stations.v1';

  /* živé vysílání ke stanici – jen zvuk streamu z YouTube.
     Odkazy nejsou v kódu, ale v `public/audio.json`: klíč je klíč stanice, hodnota
     odkaz na stream (nebo samotné ID videa). Změna odkazu tak nepotřebuje novou
     verzi frontendu ani zásah do cache (viz README, sekce Živé audio stanice). */
  let stationAudio = {};

  const state = {
    key: '',
    name: '',
    mode: 'dep', /* 'dep' = odjezdy, 'arr' = příjezdy */
    rows: [],
    signature: '',
    pollTimer: null,
    stations: [],
    large: false, /* velká stanice – ukazuje se až MAX_ROWS_BIG spojů */
    active: 0,
    results: [],
    kiosk: false,
    demo: false, /* demo režim: bez zvuku a klávesových zkratek, jen ukázka */
    panel: false, /* tohle okno je panel na druhé obrazovce (bez menu) */
    menu: false, /* tohle okno je ovládací menu – tabule v něm nikdy není */
    menuSeen: false, /* panel už někdy viděl menu (pak hlídá, jestli ještě žije) */
    menuMissing: false, /* menu zavřeno – panel zčernal, ale pamatuje si stanici */
    menuAliveAt: 0, /* kdy se naposledy ozvalo menu */
    panelConnected: false, /* v tomhle (menu) okně je otevřený panel */
    panelWin: null, /* reference na okno panelu, když ho otevřelo menu */
    panelAliveAt: 0, /* kdy se panel naposledy ozval */
    loaded: false, /* už přišla aspoň jedna odpověď se seznamem spojů */
    failAt: 0, /* kdy naposledy selhalo načtení */
    lastOkAt: 0,
    wakeLock: null,
    cursorTimer: null,
    flip: true, /* plynulý posun řádků – volba v hlavním menu */
    audio: false, /* živé vysílání stanice právě hraje */
    audioStream: '', /* které vysílání zrovna hraje – podle otevřené tabule */
    audioPlaying: false, /* přehrávač opravdu hraje (ne jen ticho po kliknutí) */
    audioError: '', /* proč se stream nepodařilo přehrát */
    volume: 100, /* hlasitost živého vysílání – načte se z úložiště níž */
    dataFromCache: false, /* poslední odpověď přišla ze service workeru, ne ze sítě */
    skew: 0, /* rozdíl hodin zařízení proti serveru (ms) – čas se bere ze serveru */
    drift: false, /* tabule SŽ změnila vzhled a data nejdou přečíst */
    hidden: false, /* okno je na pozadí – dotazy na data se pozastaví */
    startedAt: 0, /* kdy se začalo načítat – než přijde první odpověď */
    lastLatency: 0, /* jak dlouho trvalo poslední načtení (ms) */
    urlKey: '', /* stanice z adresy (?key=…) – kiosk s ní umí bezpečně obnovit stránku */
    settings: {
      fav: false, /* oblíbené a nedávné stanice (opt-in, jinak se nic neukládá) */
      rotate: false, /* střídání oblíbených stanic */
      rotateKeys: [], /* které oblíbené stanice se mají střídat (klíče) */
      rotateSec: 60,
      dim: false, /* noční ztlumení */
      dimFrom: '22:00',
      dimTo: '06:00'
    },
    favKeys: [], /* oblíbené stanice (klíče, v pořadí) */
    recentKeys: [], /* naposledy zobrazené stanice (klíče, nejnovější první) */
    update: null, /* na serveru je novější verze */
    health: null, /* poslední odpověď /api/health pro diagnostiku */
    healthAt: 0
  };

  const $ = (id) => document.getElementById(id);

  /* systémové nastavení „omezit pohyb“ (Windows, macOS, Android, iOS) */
  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function fold(s) {
    return String(s == null ? '' : s).toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  /* časy tabule jsou v českém pásmu, proto i hodiny zobrazujeme v Europe/Prague */
  const TZ = { timeZone: 'Europe/Prague' };
  function hhmm(d) {
    return d.toLocaleTimeString('cs-CZ', { ...TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function hhmmss(d) {
    return d.toLocaleTimeString('cs-CZ', { ...TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  }

  /* hodiny bereme ze serveru: data ze SŽ nesou čas, kdy je server stáhl.
     Když se hodiny zařízení rozcházejí, tabule si to srovná (na ~1 s). */
  function now() {
    return Date.now() + state.skew;
  }

  /* ---------------- odjezdy / příjezdy ---------------- */
  const COLUMNS = {
    dep: [['Pravidelný', 'Time'], ['Očekávaný', 'Estimated'], ['Vlak', 'Train'], ['Linka', 'Line'],
      ['Cíl', 'Destination'], ['přes', 'Via'], ['Kolej', 'Platform']],
    arr: [['Ze směru', 'From'], ['Linka', 'Line'], ['Pravidelný', 'Time'],
      ['Očekávaný', 'Estimated'], ['Vlak', 'Train'], ['Kolej', 'Platform']]
  };

  function renderCols() {
    $('cols').innerHTML = COLUMNS[state.mode].map(([cz, en]) =>
      '<div role="columnheader"><b>' + cz + '</b><span>' + en + '</span></div>'
    ).join('');
  }

  /* co tabule zobrazuje – čtečky obrazovky se podle toho orientují */
  function updateTableLabel() {
    const table = $('boardTable');
    if (!table) return;
    table.setAttribute('aria-label', (state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy') +
      (state.name ? ' – ' + state.name : '') + ', tabule Správy železnic');
  }

  /* hlášení pro čtečky obrazovky – tabulka samotná se nehlásí po každé vteřině */
  function announce(text) {
    const el = $('srStatus');
    if (el) el.textContent = text;
  }

  function setMode(mode) {
    state.mode = mode === 'arr' ? 'arr' : 'dep';
    const arrival = state.mode === 'arr';
    document.body.classList.toggle('is-arrival', arrival);
    $('boardTitle').innerHTML = arrival ? 'Příjezd <em>/ Arrival</em>' : 'Odjezd <em>/ Departure</em>';
    $('boardSub').textContent = '';
    renderCols();
    updateTableLabel();
    document.title = (arrival ? 'Příjezdy' : 'Odjezdy') +
      (state.name ? ' · ' + state.name : '') + ' · Správa železnic';
    state.signature = '';
    /* odjezdová a příjezdová tabule mohou mít každá jiné vysílání */
    if (state.key) syncAudio();
  }

  /* ---------------- hodiny ---------------- */
  function tickClock() {
    /* dvojtečka u hodin bliká ve stejné fázi jako časy na tabuli */
    const t = hhmm(new Date(now()));
    const i = t.indexOf(':');
    $('clock').innerHTML = i > 0
      ? esc(t.slice(0, i)) + '<span class="k-colon">:</span>' + esc(t.slice(i + 1))
      : esc(t);
    updateBlink();
  }

  /* ---------------- blikání 3 minuty před odjezdem ---------------- */
  function pragueNow() {
    const parts = new Intl.DateTimeFormat('en-GB', {
      ...TZ, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).formatToParts(new Date(now()));
    const o = {};
    parts.forEach((p) => { o[p.type] = p.value; });
    return { h: Number(o.hour) % 24, mi: Number(o.minute), s: Number(o.second) };
  }

  /* kolik ms zbývá do zadaného času (HH:MM) – počítáno v českém pásmu */
  function msToDeparture(hhmmValue) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmmValue || ''));
    if (!m) return null;
    const n = pragueNow();
    let diff = (Number(m[1]) * 3600 + Number(m[2]) * 60) - (n.h * 3600 + n.mi * 60 + n.s);
    if (diff < -6 * 3600) diff += 86400; /* odjezdy po půlnoci */
    return diff * 1000;
  }

  function updateBlink() {
    const at = now();
    const cells = document.querySelectorAll('#rows [data-blink]');
    for (let i = 0; i < cells.length; i++) {
      const diff = (Number(cells[i].dataset.blink) - at) / 1000;
      /* bliká se od 3 minut před časem až do zmizení spoje z tabule;
         když přijde zpoždění, cílem je očekávaný čas, takže blikání počká na něj */
      cells[i].classList.toggle('blink', diff <= 180);
    }
  }

  /* všechny blikající časy blikají společně – fáze je daná hodinami, ne okamžikem rozsvícení */
  function tickBlinkPhase() {
    document.documentElement.classList.toggle('blink-off', now() % 1000 >= 500);
  }

  /* ---------------- nastavení: animace posunu řádků ---------------- */
  function applyFlip(on) {
    state.flip = !!on;
    document.body.classList.toggle('no-flip', !state.flip);
    if ($('optFlip')) $('optFlip').checked = state.flip;
  }

  /* uložená volba z menu; null znamená, že uživatel se ještě nerozhodl */
  function savedFlip() {
    try {
      const saved = localStorage.getItem(ANIM_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch (e) { /* bez úložiště */ }
    return null;
  }

  function systemStill() {
    return !!(motionQuery && motionQuery.matches);
  }

  function readFlip() {
    const saved = savedFlip();
    applyFlip(saved === null ? !systemStill() : saved);
    /* změna systémového nastavení za běhu – jen dokud si to uživatel nepřepnul v menu */
    if (motionQuery && motionQuery.addEventListener) {
      motionQuery.addEventListener('change', () => {
        if (savedFlip() === null) applyFlip(!systemStill());
      });
    }
  }

  function setFlip(on) {
    applyFlip(on);
    try { localStorage.setItem(ANIM_KEY, state.flip ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  /* ---------------- nastavení: stanice, střídání, noční ztlumení ---------------- */
  function readSettings() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { saved = null; }
    let hasRotateKeys = false;
    if (saved && typeof saved === 'object') {
      const s = state.settings;
      s.fav = saved.fav === true;
      s.rotate = saved.rotate === true;
      s.rotateSec = [30, 60, 300].indexOf(Number(saved.rotateSec)) >= 0 ? Number(saved.rotateSec) : 60;
      s.dim = saved.dim === true;
      s.dimFrom = /^\d{2}:\d{2}$/.test(String(saved.dimFrom)) ? saved.dimFrom : '22:00';
      s.dimTo = /^\d{2}:\d{2}$/.test(String(saved.dimTo)) ? saved.dimTo : '06:00';
      if (Array.isArray(saved.rotateKeys)) {
        hasRotateKeys = true;
        s.rotateKeys = saved.rotateKeys.map((k) => String(k)).filter((k) => /^\d+$/.test(k)).slice(0, 12);
      }
    }
    readStations();
    /* uložené nastavení bez výběru (starší verze) střídá přes všechny oblíbené */
    if (!hasRotateKeys) state.settings.rotateKeys = state.favKeys.slice();
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch (e) { /* bez úložiště */ }
  }

  /* oblíbené a nedávné stanice se ukládají jen když si to uživatel zapne;
     do té doby si tabule o stanicích nic nepamatuje */
  function readStations() {
    state.favKeys = [];
    state.recentKeys = [];
    if (!state.settings.fav) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STATIONS_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    const clean = (list) => (Array.isArray(list) ? list : [])
      .map((k) => String(k))
      .filter((k) => /^\d+$/.test(k))
      .slice(0, 12);
    state.favKeys = clean(saved.fav);
    state.recentKeys = clean(saved.recent).filter((k) => state.favKeys.indexOf(k) === -1);
  }

  function saveStations() {
    if (!state.settings.fav) {
      try { localStorage.removeItem(STATIONS_KEY); } catch (e) { /* ignore */ }
      return;
    }
    try {
      localStorage.setItem(STATIONS_KEY, JSON.stringify({ fav: state.favKeys, recent: state.recentKeys }));
    } catch (e) { /* ignore */ }
  }

  function stationByKey(key) {
    for (let i = 0; i < state.stations.length; i++) {
      if (state.stations[i].key === key) return state.stations[i];
    }
    return null;
  }

  function isFav(key) {
    return state.favKeys.indexOf(key) >= 0;
  }

  function toggleFav(key) {
    const at = state.favKeys.indexOf(key);
    if (at >= 0) {
      state.favKeys.splice(at, 1);
      state.settings.rotateKeys = rotateSelected().filter((k) => k !== key);
    } else {
      state.favKeys.unshift(key);
      /* nová oblíbená stanice se rovnou zařadí do střídání */
      state.settings.rotateKeys = [key].concat(rotateSelected());
    }
    saveSettings();
    saveStations();
    renderSuggestions();
    renderSettings();
    scheduleRotation();
  }

  function rememberStation(key) {
    if (!state.settings.fav || !key) return;
    state.recentKeys = [key].concat(state.recentKeys.filter((k) => k !== key)).slice(0, 8);
    saveStations();
  }

  function favorites() {
    return state.favKeys.map(stationByKey).filter(Boolean);
  }

  /* které oblíbené stanice se mají střídat – vybírá se pod vypínačem střídání;
     klíč, který už není oblíbený, se do střídání nepočítá */
  function rotateSelected() {
    const sel = Array.isArray(state.settings.rotateKeys) ? state.settings.rotateKeys : [];
    return state.favKeys.filter((k) => sel.indexOf(k) >= 0);
  }

  function rotationStations() {
    return rotateSelected().map(stationByKey).filter(Boolean);
  }

  /* ---------------- střídání oblíbených stanic ---------------- */
  let rotateTimer = null;

  function rotationActive() {
    return !!(state.settings.fav && state.settings.rotate && state.key &&
      !isMenuMode() && rotationStations().length >= 2);
  }

  /* zapíná se v menu a běží jen tam, kde je opravdu vidět tabule */
  function scheduleRotation() {
    if (rotateTimer) { clearInterval(rotateTimer); rotateTimer = null; }
    if (!rotationActive()) { renderSettings(); return; }
    rotateTimer = setInterval(rotateNext, Math.max(10, state.settings.rotateSec) * 1000);
    renderSettings();
  }

  function rotateNext() {
    if (!rotationActive() || pickerOpen() || document.visibilityState === 'hidden') return;
    const list = rotationStations();
    if (list.length < 2) return;
    const at = list.map((s) => s.key).indexOf(state.key);
    const next = list[(at + 1) % list.length];
    if (!next || next.key === state.key) return;
    showBoard(next.key, state.mode, next.name);
  }

  /* ---------------- noční ztlumení podle času, který si uživatel nastaví ---------------- */
  function minutesOfDay(hhmmValue) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmmValue || ''));
    if (!m) return null;
    const h = Number(m[1]);
    const mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }

  /* okno přes půlnoc (22:00–06:00) i přes den (12:00–13:00) */
  function inTimeWindow(from, to) {
    const a = minutesOfDay(from);
    const b = minutesOfDay(to);
    if (a == null || b == null || a === b) return false;
    const n = pragueNow();
    const t = n.h * 60 + n.mi;
    return a < b ? (t >= a && t < b) : (t >= a || t < b);
  }

  function applyDim() {
    const on = !!(state.settings.dim && inTimeWindow(state.settings.dimFrom, state.settings.dimTo));
    document.body.classList.toggle('is-dim', on);
    const chip = $('dimChip');
    if (chip) {
      chip.textContent = !state.settings.dim ? 'vypnuto' : (on ? 'ztlumeno' : 'nesvítí');
      chip.className = 'set-chip ' + (state.settings.dim ? 'is-on' : 'is-off');
    }
  }

  /* nastavení v menu ukazuje vždy to, co je opravdu uložené */
  function renderSettings() {
    const s = state.settings;
    const set = (id, prop, value) => {
      const el = $(id);
      if (el && el[prop] !== value) el[prop] = value;
    };
    set('optFav', 'checked', s.fav);
    set('optRotate', 'checked', s.rotate);
    set('optRotateEvery', 'value', String(s.rotateSec));
    set('optDim', 'checked', s.dim);
    set('optDimFrom', 'value', s.dimFrom);
    set('optDimTo', 'value', s.dimTo);
    const chip = $('favChip');
    if (chip) {
      chip.textContent = !s.fav ? 'vypnuto' : state.favKeys.length + ' oblíbených';
      chip.className = 'set-chip ' + (s.fav ? 'is-on' : 'is-off');
    }
    const info = $('favState');
    if (info) {
      const count = rotationStations().length;
      info.textContent = !s.fav
        ? 'Oblíbené se neukládají – tabule si nic o stanicích nepamatuje.'
        : (state.favKeys.length < 2
          ? 'Označte hvězdičkou aspoň dvě stanice, mezi kterými se má tabule střídat.'
          : (count < 2
            ? 'Vyberte výš aspoň dvě stanice, mezi kterými se má tabule střídat.'
            : 'Střídání má ' + count + (count >= 5 ? ' stanic.' : (count === 1 ? ' stanici.' : ' stanice.'))));
    }
    const pickBox = $('rotatePickBox');
    if (pickBox) pickBox.hidden = !s.rotate || !favorites().length;
    const pickChip = $('rotatePickChip');
    if (pickChip) {
      const n = rotationStations().length;
      pickChip.textContent = n + ' z ' + favorites().length;
      pickChip.className = 'set-chip ' + (n >= 2 ? 'is-on' : 'is-off');
    }
    renderRotateList();
    const box = $('rotateEveryBox');
    if (box) box.hidden = !s.rotate;
    applyDim();
    renderTiles();
  }

  /* seznam oblíbených stanic s zaškrtávacími políčky pro střídání */
  function renderRotateList() {
    const box = $('rotateList');
    if (!box) return;
    const selected = rotateSelected();
    const html = state.favKeys.map((key) => {
      const st = stationByKey(key);
      if (!st) return '';
      return '<label><input type="checkbox" data-rotate-key="' + esc(key) + '"' +
        (selected.indexOf(key) >= 0 ? ' checked' : '') + '>' +
        '<span>' + esc(st.name) + '</span></label>';
    }).join('');
    box.innerHTML = html || '<span class="rotate-empty">Zatím nemáte žádné oblíbené stanice.</span>';
  }

  /* záložky v nastavení: Panel, Zvuk, Vzhled, Stav */
  function selectSettingsTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.picker-tab'), (btn) => {
      const on = btn.dataset.tab === name;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-tab-panel]'), (panel) => {
      panel.hidden = panel.dataset.tabPanel !== name;
    });
  }

  /* ---------------- živé audio stanice ---------------- */
  const AUDIO_VOLUME_KEY = 'cdTabule.volume.v1';
  const AUDIO_VOLUME_DEFAULT = 100;
  /* zvuk se po vstupu na tabuli neobjeví rázem, ale plynule zesílí na uloženou hodnotu */
  const AUDIO_FADE_MS = 2600;
  const AUDIO_FADE_STEP_MS = 90;
  /* když stream přestane hrát (spadlý přenos, zaseknuté načítání), tabule to zkusí
     sama znovu – na kiosku se nikdo nedívá do menu, takže ticho nesmí být trvalé */
  const AUDIO_WATCH_MS = 10000;          /* jak často se stav přehrávače kontroluje */
  const AUDIO_START_GRACE_MS = 15000;    /* kolik dostane na rozjezd, než ho zkusíme znovu */
  const AUDIO_STALL_MS = 45000;          /* jak dlouho smí „hrát“ bez posunu času */
  const AUDIO_RETRY_MAX = 3;             /* kolik pokusů v řadě */
  const AUDIO_RETRY_COOLDOWN_MS = 60 * 1000; /* po vyčerpání pokusů chvíle klidu */
  /* odkazy na vysílání jsou data, ne kód – service worker je drží (nejdřív síť) */
  const AUDIO_CONFIG_URL = 'audio.json';
  /* kiosk, který dlouho nedostal čerstvá data, se sám reloadne */
  const STALE_RELOAD_MS = 10 * 60 * 1000;
  const RELOAD_KEY = 'cdTabule.reload.v1';

  let audioConfigReady = false;
  let audioConfigError = false;
  /* stav hlídače přehrávače (viz audioWatchdog níž) */
  let audioStartedAt = 0;      /* kdy se naposledy spustil přehrávač */
  let audioProgressAt = 0;     /* kdy se naposledy posunul čas streamu */
  let audioProgressTime = -1;  /* poslední známý čas streamu */
  let audioRetries = 0;        /* pokusy o obnovení v řadě */
  let audioRetryAt = 0;        /* kdy smíme zkusit znovu po vyčerpání pokusů */

  /* načte odkazy na vysílání; když se to nepovede, tabule hraje dál bez nich
     a v menu to řekne – ticho tak nevypadá jako záhada */
  function loadAudioConfig() {
    return fetch(AUDIO_CONFIG_URL, { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((map) => {
        if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('očekávám objekt');
        stationAudio = map;
        audioConfigError = false;
      })
      .catch((err) => {
        stationAudio = {};
        audioConfigError = true;
        console.warn('[tabule] audio.json se nenačetlo:', err && err.message ? err.message : err);
      })
      .then(() => {
        audioConfigReady = true;
        if (state.key) syncAudio();
        else renderAudio();
      });
  }

  let ytApiPromise = null; /* YouTube IFrame API – načte se jednou za stránku */
  let ytPlayer = null; /* přehrávač, dokud zvuk běží */
  let audioStartTimer = null; /* hlídá, jestli se stream vůbec rozjel */
  let audioFadeTimer = null; /* postupné zesilování z ticha */
  let audioHostSeq = 0; /* každý přehrávač dostane vlastní prvek, ať se nový nepere se starým */

  function youtubeId(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    if (/^[\w-]{11}$/.test(v)) return v;
    const m = /(?:youtu\.be\/|v=|\/live\/|\/embed\/|\/shorts\/)([\w-]{11})/.exec(v);
    return m ? m[1] : '';
  }

  function audioFor(key) {
    const cfg = stationAudio[key];
    if (!cfg) return null;
    /* stanice může mít jiné vysílání pro odjezdy a příjezdy: { dep: '…', arr: '…' } */
    const stream = cfg[state.mode] || cfg.stream;
    return youtubeId(stream) ? { stream: stream, label: cfg.label } : null;
  }

  /* hlasitost se pamatuje v prohlížeči, aby kiosk po restartu hrál stejně */
  function readVolume() {
    try {
      const v = Number(localStorage.getItem(AUDIO_VOLUME_KEY));
      if (Number.isFinite(v) && v >= 0 && v <= 100) return Math.round(v);
    } catch (e) { /* bez úložiště */ }
    return AUDIO_VOLUME_DEFAULT;
  }

  /* plynulá změna hlasitosti: jezdce posílají hodnotu po 1 %, takže zvuk
     nenaskakuje po pěti procentech; uložení i zpráva do panelu se lehce
     zpozdí, aby psaní do úložiště neškubalo přehráváním */
  let volSaveTimer = null;
  let volSendTimer = null;
  let volFrame = 0;

  function setVolume(value, opts) {
    const v = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    /* ruční změna hlasitosti má přednost před rozpracovaným zesilováním */
    if (audioFadeTimer) { clearInterval(audioFadeTimer); audioFadeTimer = null; }
    state.volume = v;
    if (ytPlayer && ytPlayer.setVolume) {
      try { ytPlayer.setVolume(v); } catch (e) { /* přehrávač už není */ }
    }
    applyVolumeUI();
    if (!opts || !opts.fromPeer) {
      if (volSaveTimer) clearTimeout(volSaveTimer);
      volSaveTimer = setTimeout(() => {
        volSaveTimer = null;
        try { localStorage.setItem(AUDIO_VOLUME_KEY, String(state.volume)); } catch (e) { /* ignore */ }
      }, 180);
      /* menu nemá vlastní přehrávač – hlasitost musí dostat panel, který hraje */
      if (isMenuMode()) {
        if (volSendTimer) clearTimeout(volSendTimer);
        volSendTimer = setTimeout(() => {
          volSendTimer = null;
          sendToPanel({ type: 'volume', volume: state.volume });
        }, 40);
      } else if (state.panel) {
        if (volSendTimer) clearTimeout(volSendTimer);
        volSendTimer = setTimeout(() => {
          volSendTimer = null;
          sendToPanel({ type: 'volume-state', volume: state.volume });
        }, 40);
      }
    }
    renderAudioSoon();
  }

  /* jezdec je jen v menu; na tabuli se hodnota mění klávesami, takže se musí
     po každé změně promítnout i do menu */
  function applyVolumeUI() {
    const slider = $('optVolume');
    if (slider) {
      if (slider.value !== String(state.volume)) slider.value = String(state.volume);
      slider.style.setProperty('--fill', state.volume + '%');
    }
    const out = $('volValue');
    if (out) out.textContent = state.volume + ' %';
  }

  /* klávesy +/− nemají na tabuli žádné tlačítko, takže se nová hlasitost
     na chvíli ukáže ve stavovém řádku patičky a pak se vrátí původní text */
  let volHintTimer = null;
  let volHintPrev = null;
  let volHintText = '';

  function flashVolume() {
    const el = $('kStatus');
    if (!el) return;
    if (!volHintTimer) volHintPrev = { text: el.textContent, cls: el.className };
    volHintText = 'Hlasitost ' + state.volume + ' %';
    setStatus('', volHintText);
    clearTimeout(volHintTimer);
    volHintTimer = setTimeout(() => {
      volHintTimer = null;
      const cur = $('kStatus');
      const prev = volHintPrev;
      volHintPrev = null;
      if (!cur || !prev || cur.textContent !== volHintText) return;
      cur.textContent = prev.text;
      cur.className = prev.cls;
    }, 1800);
  }

  /* překreslení stavu zvuku nejvýš jednou za snímek, ať je tažení jezdce plynulé */
  function renderAudioSoon() {
    if (volFrame) return;
    volFrame = requestAnimationFrame(() => {
      volFrame = 0;
      renderAudio();
    });
  }

  function renderAudio() {
    const cfg = audioFor(state.key);
    const unlockBtn = $('audioUnlock');
    if (unlockBtn) {
      /* tlačítko je vidět vždy, když stanice vysílání má a zvuk právě nehraje.
         Jedno kliknutí je jediná jistota, když prohlížeč zvuk zablokuje. */
      unlockBtn.hidden = !(cfg && audioAllowed() && !state.audioPlaying);
    }
    /* zvuk patří panelu – menu na PC mlčí, aby hrálo jen jedno zařízení */
    const muted = !audioAllowed();
    /* hlasitost jde nastavit vždy, i u stanice bez vysílání – platí pro každou,
       která stream má; ovládání je jen v „Stav a nastavení“, tabule zůstává čistá */
    const box = $('audioSetup');
    if (!box) return;
    applyVolumeUI();
    const chip = $('audioChip');
    const setChip = (cls, text) => {
      if (!chip) return;
      chip.className = 'set-chip ' + cls;
      chip.textContent = text;
    };
    const st = $('audioState');
    st.className = 'set-state';
    if (!audioConfigReady) {
      setChip('is-off', 'načítám…');
      st.textContent = 'Načítám odkazy na vysílání…';
      return;
    }
    if (!cfg) {
      if (audioConfigError) {
        setChip('is-warn', 'chyba');
        st.classList.add('err');
        st.textContent = 'Odkazy na vysílání se nenačetly – zkontrolujte připojení a obnovte stránku.';
      } else {
        setChip('is-off', state.key ? 'bez vysílání' : 'ticho');
        st.textContent = (state.key ? 'Tato stanice živé vysílání nemá' : 'Hlasitost pro stanice s živým vysíláním') +
          ' · ' + state.volume + ' %';
      }
      return;
    }
    if (muted) {
      setChip('is-on', 'hraje v panelu');
      st.textContent = 'Zvuk hraje v panelu na druhé obrazovce · hlasitost ' + state.volume + ' %';
      return;
    }
    if (state.audioError) {
      setChip('is-warn', 'chyba');
      st.classList.add('err');
      st.textContent = state.audioError;
    } else if (state.audio && state.audioPlaying) {
      setChip('is-live', 'vysílá');
      st.textContent = 'Vysílání běží · hlasitost ' + state.volume + ' %';
    } else if (state.audio) {
      setChip('is-warn', audioRetries ? 'obnovuji' : 'spouští se');
      st.textContent = audioRetries
        ? 'Vysílání se obnovuje (pokus ' + audioRetries + '/' + AUDIO_RETRY_MAX + ')…'
        : 'Vysílání se spouští…';
    } else {
      setChip('is-off', 'vypnuto');
      st.textContent = 'Zvuk je vypnutý · hlasitost ' + state.volume + ' %';
    }
  }

  /* zvuk patří jen ke stanicím se streamem a spouští se sám při vstupu na jejich tabuli.
     Když se otevře jiná tabule (jiná stanice nebo jiné vysílání pro odjezdy/příjezdy),
     hraje se to její – staré vysílání se nesmí táhnout dál. */
  function syncAudio() {
    if (!audioAllowed()) {
      if (state.audio) stopAudio();
      else renderAudio();
      return;
    }
    const cfg = audioFor(state.key);
    const id = cfg ? youtubeId(cfg.stream) : '';
    if (!id) {
      if (state.audio) stopAudio();
      else renderAudio();
      return;
    }
    if (!state.audio || state.audioStream !== id) {
      if (state.audio) stopAudio();
      /* jiná tabule = nový přenos, počítadlo pokusů začíná od nuly */
      audioRetries = 0;
      audioRetryAt = 0;
      setTimeout(startAudio, 500);
      return;
    }
    renderAudio();
  }

  function destroyPlayer() {
    if (audioStartTimer) { clearTimeout(audioStartTimer); audioStartTimer = null; }
    if (audioFadeTimer) { clearInterval(audioFadeTimer); audioFadeTimer = null; }
    if (ytPlayer) {
      try { if (ytPlayer.stopVideo) ytPlayer.stopVideo(); } catch (e) { /* ignore */ }
      try { if (ytPlayer.destroy) ytPlayer.destroy(); } catch (e) { /* ignore */ }
      ytPlayer = null;
    }
    const frame = $('audioFrame');
    if (frame) frame.innerHTML = '';
    /* odstranit hostitele, které jsme vložili přímo do body */
    document.querySelectorAll('.k-audio-host').forEach((el) => { try { el.remove(); } catch (e) { /* ignore */ } });
  }

  function stopAudio() {
    state.audio = false;
    state.audioStream = '';
    state.audioPlaying = false;
    state.audioError = '';
    audioStartedAt = 0;
    audioProgressAt = 0;
    audioProgressTime = -1;
    audioRetries = 0;
    audioRetryAt = 0;
    destroyPlayer();
    renderAudio();
  }

  /* hláška pro menu – ticho na kiosku tak nevypadá jako záhada */
  function audioFailed(code) {
    state.audioPlaying = false;
    if (code === 'iframe_api' || code === 'start') armAudioRetry();
    if (code === 'iframe_api') {
      state.audioError = 'Přehrávač YouTube se nenačetl – zkontrolujte připojení k internetu.';
    } else if (code === 'start') {
      state.audioError = 'Stream se nespustil. Prohlížeč mohl zablokovat zvuk – klikněte kamkoli na tabuli, nebo kiosk spusťte s --autoplay-policy=no-user-gesture-required.';
    } else if (code === 101 || code === 150 || code === 153) {
      state.audioError = 'YouTube přehrání nepovolil (kód ' + code + '). Zkuste jiný odkaz na vysílání v public/audio.json.';
    } else if (code === 100) {
      state.audioError = 'Stream už není dostupný.';
    } else if (code === 2) {
      state.audioError = 'Odkaz na stream není platný.';
    } else {
      state.audioError = 'Stream se nepodařilo přehrát (kód ' + code + ').';
    }
    renderAudio();
  }

  let audioRetryArmed = false;

  /* prohlížeče pustí zvuk bez gesta jen někdy – po prvním kliknutí nebo klávese
     to zkusíme znovu samo, ať kiosk nemusí nikdo obsluhovat */
  function armAudioRetry() {
    if (audioRetryArmed) return;
    audioRetryArmed = true;
    const retry = () => {
      document.removeEventListener('pointerdown', retry, true);
      document.removeEventListener('keydown', retry, true);
      audioRetryArmed = false;
      if (!state.audio || !audioFor(state.key)) return;
      /* odemčení zvuku musí proběhnout přímo v gestu – prohlížeč jinak zvuk nepustí */
      state.audioError = '';
      audioRetries = 0;
      audioRetryAt = 0;
      state.audioPlaying = false;
      audioStartedAt = Date.now();
      /* nový přehrávač se zvukem – starý mohl zůstat zablokovaný */
      startAudio(true);
    };
    document.addEventListener('pointerdown', retry, true);
    document.addEventListener('keydown', retry, true);
  }

  /* přehrávač startuje ztlumený, aby ho prohlížeč vůbec pustil (autoplay).
     Jakmile stream hraje, musí se zvuk odemknout – jinak přehrávač běží a je ticho. */
  function unmutePlayer() {
    if (!ytPlayer) return false;
    try { if (ytPlayer.isMuted && ytPlayer.isMuted()) ytPlayer.unMute(); } catch (e) { /* ignore */ }
    let muted = true;
    try { muted = ytPlayer.isMuted ? !!ytPlayer.isMuted() : false; } catch (e) { muted = false; }
    return !muted;
  }

  /* plynulé zesílení z 0 na uloženou hlasitost – žádné prásknutí do ticha */
  function fadeIn() {
    if (audioFadeTimer) { clearInterval(audioFadeTimer); audioFadeTimer = null; }
    unmutePlayer();
    const target = Math.max(0, Math.min(100, state.volume));
    if (!target) return;
    const steps = Math.max(1, Math.round(AUDIO_FADE_MS / AUDIO_FADE_STEP_MS));
    let step = 0;
    audioFadeTimer = setInterval(() => {
      step++;
      const v = Math.round(target * Math.min(1, step / steps));
      try {
        if (!ytPlayer || !ytPlayer.setVolume) throw new Error('přehrávač už není');
        ytPlayer.setVolume(v);
      } catch (e) {
        clearInterval(audioFadeTimer); audioFadeTimer = null; return;
      }
      if (step >= steps) { clearInterval(audioFadeTimer); audioFadeTimer = null; }
    }, AUDIO_FADE_STEP_MS);
  }

  function loadYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      const fail = () => { ytApiPromise = null; reject(new Error('iframe_api')); };
      const timer = setTimeout(fail, 8000);
      window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT); };
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => { clearTimeout(timer); fail(); };
      document.head.appendChild(script);
    });
    return ytApiPromise;
  }

  /* YouTube neumí pustit jen zvuk, proto se oficiální přehrávač vkládá mimo obraz –
     slyšet je stream, tabule zůstane čistá. Přes IFrame API jde navíc hlasitost
     i poznat, že se stream opravdu nerozjel. */
  function startAudio(withSound) {
    const cfg = audioFor(state.key);
    const frame = $('audioFrame');
    if (!cfg || !frame) return;
    destroyPlayer();
    const hostId = 'ytAudioHost' + (++audioHostSeq);
    /* přehrávač vkládáme do body, ne do audioFrame – YouTube na některých
       zařízeních (iOS) blokuje přehrávání v prvku schovaném přes CSS */
    const host = document.createElement('div');
    host.id = hostId;
    host.className = 'k-audio-host';
    document.body.appendChild(host);
    state.audio = true;
    state.audioStream = youtubeId(cfg.stream);
    state.audioPlaying = false;
    state.audioError = '';
    audioStartedAt = Date.now();
    audioProgressAt = 0;
    audioProgressTime = -1;
    renderAudio();
    const key = state.key;
    const vid = youtubeId(cfg.stream);
    const origin = (location && location.origin) ? location.origin : '';
    /* na mobilech (iOS) smí přehrávač se zvukem nastartovat jen v rámci
       uživatelského gesta – proto se player vytváří synchronně, když je API
       už načtené (načítáme ho předem při startu stránky), a playVideo() se
       volá hned, ne až v asynchronním onReady */
    const createPlayer = (YT) => {
      if (!state.audio || state.key !== key) return;
      ytPlayer = new YT.Player(hostId, {
        videoId: vid,
        /* ztlumený start projde autoplay politikou i bez gesta; se zvukem
           startujeme jen z kliknutí (withSound) */
        playerVars: { autoplay: 1, playsinline: 1, rel: 0, mute: withSound ? 0 : 1, origin: location.origin },
        events: {
          onReady: (e) => {
            /* začínáme z ticha, zesílí se až když stream opravdu hraje */
            try { e.target.setVolume(0); } catch (err) { /* ignore */ }
            /* start z kliknutí smí hrát hned se zvukem */
            if (withSound) { try { if (e.target.unMute) e.target.unMute(); } catch (err) { /* ignore */ } }
            /* když se stream do pár vteřin nerozjede (blokované přehrávání),
               menu to řekne místo věčného ticha */
            if (!audioRetries) {
              audioStartTimer = setTimeout(() => {
                if (state.audio && !state.audioPlaying && !state.audioError) audioFailed('start');
              }, 9000);
            }
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.PLAYING) {
              /* stream běží, ale přehrávač je ztlumený → odemknout zvuk.
                 YouTube stav ztlumení chvíli dopočítává, proto se ptáme znovu. */
              unmutePlayer();
              setTimeout(() => {
                if (!state.audio || !state.audioPlaying) return;
                if (!unmutePlayer()) audioFailed('start');
              }, 2000);
              const wasPlaying = state.audioPlaying;
              state.audioPlaying = true;
              state.audioError = '';
              audioRetries = 0;
              audioRetryAt = 0;
              audioProgressAt = Date.now();
              audioProgressTime = -1;
              if (audioStartTimer) { clearTimeout(audioStartTimer); audioStartTimer = null; }
              if (!wasPlaying) fadeIn();
              renderAudio();
            } else if (e.data === YT.PlayerState.ENDED) {
              /* vysílání skončilo – hlídač ho za chvíli zkusí otevřít znovu */
              state.audioPlaying = false;
              audioStartedAt = Date.now();
              renderAudio();
            }
          },
          onError: (e) => audioFailed(e.data),
          onAutoplayBlocked: () => {
            /* prohlížeč (typicky iOS) zablokoval autoplay se zvukem –
               zkusíme to znovu při prvním kliknutí/klávese */
            audioFailed('start');
            armAudioRetry();
          }
        }
      });
      /* synchronní pokus o spuštění – na mobilech může projít jen v rámci gesta */
      try { if (ytPlayer && ytPlayer.playVideo) ytPlayer.playVideo(); } catch (err) { /* ignore */ }
    };
    if (window.YT && window.YT.Player) {
      createPlayer(window.YT);
    } else {
      loadYouTubeApi().then(createPlayer).catch(() => audioFailed('iframe_api'));
    }
  }

  /* hlídač přehrávače: ticho ani zamrzlý obraz nesmí zůstat do rána.
     Když stream nehraje nebo se jeho čas neposouvá, zkusí ho znovu otevřít;
     po třech pokusech dá minutu klidu a pak to zkusí znovu. */
  function audioWatchdog() {
    if (!state.audio || document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (audioRetryAt) {
      if (now >= audioRetryAt) {
        audioRetryAt = 0;
        audioRetries = 0;
        startAudio();
      }
      return;
    }
    /* prohlížeč zvuk zablokoval – čekáme na klik nebo klávesu, marné pokusy nemají smysl */
    if (audioRetryArmed) return;
    if (state.audioPlaying) {
      /* prohlížeč mohl přehrávač znovu ztlumit – ticho se musí řešit, ne mlčet */
      if (!unmutePlayer()) {
        audioFailed('start');
        return;
      }
      let t = -1;
      try { t = ytPlayer && ytPlayer.getCurrentTime ? ytPlayer.getCurrentTime() : -1; } catch (e) { t = -1; }
      /* u živého přenosu se čas posouvá; nula znamená „ještě nevím“, ne zaseknutí */
      if (t > 0) {
        if (t !== audioProgressTime) {
          audioProgressTime = t;
          audioProgressAt = now;
        } else if (audioProgressAt && now - audioProgressAt > AUDIO_STALL_MS) {
          retryAudio('přenos se zasekl');
        }
      }
      return;
    }
    if (!audioStartedAt) { audioStartedAt = now; return; }
    if (now - audioStartedAt > AUDIO_START_GRACE_MS) retryAudio('stream se nespustil');
  }

  function retryAudio(reason) {
    state.audioPlaying = false;
    if (audioRetries >= AUDIO_RETRY_MAX) {
      audioRetryAt = Date.now() + AUDIO_RETRY_COOLDOWN_MS;
      state.audioError = 'Vysílání se nedaří obnovit (' + reason + ') – tabule to zkusí znovu za minutu.';
      renderAudio();
      return;
    }
    audioRetries++;
    audioStartedAt = 0;
    audioProgressAt = 0;
    audioProgressTime = -1;
    startAudio();
    renderAudio();
  }

  /* co tabule řekne serveru o zvuku – v /api/health je pak vidět i ticho na kiosku */
  function audioStatusParam() {
    if (!state.audio) return 'off';
    if (state.audioPlaying) return 'playing';
    if (state.audioError) return audioRetryArmed ? 'blocked' : 'failed';
    return audioRetries ? 'retrying' : 'starting';
  }

  /* ---------------- panel na druhé obrazovce ---------------- */
  /* Menu (okno na monitoru PC) a panel (okno na rozšířené obrazovce) jsou dvě
     okna stejné adresy. Spolu mluví jen přes BroadcastChannel, takže musí jít
     o stejný prohlížeč a stejný profil – jinak o sobě nevědí. */
  const CHANNEL_NAME = 'cdTabule.board.v1';
  const PANEL_ALIVE_MS = 8000;   /* když se panel 8 s neozve, bereme ho jako zavřený */
  const PANEL_PING_MS = 3000;
  const MENU_KEY = 'cdTabule.menu.v1'; /* tohle okno je menu i po obnovení stránky */
  let channel = null;
  let panelNote = '';
  let menuGoneTimer = null; /* chvíle strpení, než panel zčerná po zavření menu */
  const MENU_STALE_MS = 90 * 1000; /* rezerva pro prohlížeč, který tlumí časovače na pozadí */
  /* sdílená značka „panel právě běží“ – menu podle ní pozná režim dřív, než se panel stihne ozvat,
     takže omylem nezačne hrát zvuk ani stahovat data */
  const PANEL_MARK_KEY = 'cdTabule.panel.v1';

  function markPanelAlive() {
    try { localStorage.setItem(PANEL_MARK_KEY, String(Date.now())); } catch (e) { /* bez úložiště */ }
  }

  function clearPanelMark() {
    try { localStorage.removeItem(PANEL_MARK_KEY); } catch (e) { /* ignore */ }
  }

  function panelMarkFresh() {
    try {
      const at = Number(localStorage.getItem(PANEL_MARK_KEY));
      return Number.isFinite(at) && at > 0 && Date.now() - at < MENU_STALE_MS;
    } catch (e) { return false; }
  }

  function initChannel() {
    if (!('BroadcastChannel' in window)) return;
    try { channel = new BroadcastChannel(CHANNEL_NAME); } catch (e) { channel = null; return; }
    channel.addEventListener('message', onChannelMessage);
    window.addEventListener('pagehide', () => {
      if (state.panel) {
        clearPanelMark();
        sendToPanel({ type: 'panel-bye' });
      } else if (state.menu) {
        /* zavření okna s menu – panel má zčernat hned, ne až po minutě */
        sendToPanel({ type: 'menu-bye' });
      }
    });
  }

  function sendToPanel(msg) {
    if (!channel) return;
    try { channel.postMessage(msg); } catch (e) { /* okno už není */ }
  }

  function onChannelMessage(event) {
    const msg = event.data || {};
    if (state.panel) {
      /* panel poslouchá menu a jeho příkazy */
      if (msg.type === 'menu-hello') {
        panelMenuAlive();
        /* hned menu řekneme, co na panelu běží – po obnovení menu se podle toho sparujeme */
        sendToPanel({ type: 'panel-hello', key: state.key, mode: state.mode });
      } else if (msg.type === 'menu-alive') {
        panelMenuAlive();
      } else if (msg.type === 'menu-bye') {
        panelMenuBye();
      } else if (msg.type === 'show') {
        const key = String(msg.key || '');
        if (!/^\d+$/.test(key)) return;
        /* stejná stanice se nemusí načítat znovu – jen se rozsvítí, když byla černá */
        if (key === state.key && msg.mode === state.mode && state.loaded && !state.menuMissing) {
          updateBlank();
          revealBoard();
          return;
        }
        showBoard(key, msg.mode, '');
      } else if (msg.type === 'volume') {
        /* hlasitost z menu platí v panelu okamžitě, i když menu právě mění stanici */
        setVolume(msg.volume, { fromPeer: true });
      } else if (msg.type === 'blank') {
        clearBoard();
      }
      return;
    }
    if (msg.type === 'panel-hello' || msg.type === 'panel-alive') {
      state.panelAliveAt = Date.now();
      if (!state.panelConnected) {
        state.panelConnected = true;
        /* panel existuje = tohle okno je menu, tabule v něm nemá co dělat */
        enterMenuMode();
        renderPanelSetup();
        renderAudio();
      }
      const adopted = adoptPanelState(msg);
      /* při spárování si vezmeme hlasitost panelu; průběžné pingy ji nepřepisují,
         aby nevrátily hodnotu zpátky během tažení jezdce v menu */
      if (msg.type === 'panel-hello' && typeof msg.volume === 'number' && msg.volume !== state.volume) {
        setVolume(msg.volume, { fromPeer: true });
      }
      /* po obnovení menu si vezmeme stanici z panelu, ať obě okna pokračují spolu */
      if (msg.type === 'panel-hello' && !adopted) answerPanel();
    } else if (msg.type === 'volume-state') {
      setVolume(msg.volume, { fromPeer: true });
    } else if (msg.type === 'panel-bye') {
      state.panelConnected = false;
      renderPanelSetup();
      renderAudio();
    }
  }

  /* menu po startu nemá vybranou stanici – převezme ji z běžícího panelu */
  function adoptPanelState(msg) {
    if (state.key) return false;
    const key = String(msg.key || '');
    if (!/^\d+$/.test(key)) return false;
    state.key = key;
    state.mode = msg.mode === 'arr' ? 'arr' : 'dep';
    renderSuggestions();
    updateMenuHint();
    return true;
  }

  /* ---------------- panel hlídá, jestli je menu ještě otevřené ---------------- */
  function panelMenuAlive() {
    state.menuSeen = true;
    state.menuAliveAt = Date.now();
    if (menuGoneTimer) { clearTimeout(menuGoneTimer); menuGoneTimer = null; }
    if (state.menuMissing) setMenuMissing(false);
  }

  function panelMenuBye() {
    if (!state.menuSeen) return;
    /* menu se může jen obnovovat – chvíli počkáme, jestli se zas neozve */
    if (menuGoneTimer) clearTimeout(menuGoneTimer);
    menuGoneTimer = setTimeout(() => {
      menuGoneTimer = null;
      if (Date.now() - state.menuAliveAt > 2000) setMenuMissing(true);
    }, 3000);
  }

  function setMenuMissing(missing) {
    if (state.menuMissing === missing) return;
    state.menuMissing = missing;
    if (missing) {
      /* zavřené menu = panel zčerná a ztichne, ale stanici si pamatuje pro příští spárování */
      if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
      stopAudio();
    } else if (state.key) {
      startPolling();
      syncAudio();
    }
    updateBlank();
    if (!missing) revealBoard();
  }

  /* Panel už sám nehlídá, jestli je menu vzhůru. Prohlížeč umí uspat okno na pozadí
     a panel pak zbytečně zčernal, i když menu běželo. Panel zhasne jen na pokyn
     menu: tlačítkem „Zastavit vysílání" nebo při zavření okna s menu. */
  function checkMenuAlive() {
    if (!state.panel || state.menuMissing) return;
  }

  /* panel se po otevření ptá, co má zobrazit – otevřené menu znamená černou */
  function answerPanel() {
    /* menu je jen ovládání – panel drží vybranou stanici, černý je jen dokud žádná není */
    sendToPanel({ type: 'volume', volume: state.volume });
    if (state.key) sendToPanel({ type: 'show', key: state.key, mode: state.mode });
    else sendToPanel({ type: 'blank' });
  }

  function pickerOpen() {
    return $('stationPicker').classList.contains('open');
  }

  function panelIsOpen() {
    if (state.panelWin && !state.panelWin.closed) return true;
    return Date.now() - state.panelAliveAt < PANEL_ALIVE_MS;
  }

  /* okno, ze kterého se panel otevřel, je od té chvíle jen menu – tabule v něm není */
  function isMenuMode() {
    return !state.panel && (state.menu || state.panelConnected);
  }

  function enterMenuMode() {
    if (state.panel) return;
    state.menu = true;
    try { sessionStorage.setItem(MENU_KEY, '1'); } catch (e) { /* bez úložiště */ }
    document.body.classList.add('is-menu');
    /* místní tabule v menu nemá co dělat – šetříme dotazy i překreslování */
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
    state.rows = [];
    state.signature = '';
    state.loaded = false;
    state.lastOkAt = 0;
    stopAudio();
    renderRows();
    renderPanelSetup();
  }

  function leaveMenuMode() {
    try { sessionStorage.removeItem(MENU_KEY); } catch (e) { /* ignore */ }
    window.location.reload();
  }

  function openPanel() {
    if (state.panel) return;
    if (state.panelWin && !state.panelWin.closed) {
      try { state.panelWin.focus(); } catch (e) { /* okno nejde aktivovat */ }
      return;
    }
    /* když je otevřené menu, panel stejně zčerná – klíč do adresy nedáváme */
    const withKey = state.key && !pickerOpen();
    const url = location.pathname + '?panel=1' +
      (withKey ? '&key=' + encodeURIComponent(state.key) + '&mode=' + state.mode : '');
    const win = window.open(url, 'tabulePanel', 'width=1280,height=720');
    if (!win) {
      renderPanelSetup('Prohlížeč okno zablokoval – povolte vyskakovací okna pro tuhle stránku.');
      return;
    }
    state.panelWin = win;
    /* otevření panelu je potvrzení, že jsou dvě obrazovky – tohle okno zůstane menu */
    enterMenuMode();
    renderPanelSetup();
    /* panel se ozve sám, ale pro jistotu pošleme stav i tak */
    setTimeout(answerPanel, 500);
    setTimeout(answerPanel, 1500);
  }

  function closePanelWindow() {
    if (state.panelWin && !state.panelWin.closed) {
      try { state.panelWin.close(); } catch (e) { /* okno už není */ }
    }
    state.panelWin = null;
    state.panelConnected = false;
    state.panelAliveAt = 0;
    renderPanelSetup();
    renderAudio();
  }

  /* zastavení vysílání na druhou obrazovku: panel zčerná a ztichne, menu si stanici pamatuje */
  function stopPanelBroadcast() {
    if (!panelIsOpen()) return;
    sendToPanel({ type: 'blank' });
    panelNote = 'Vysílání na panel zastaveno – panel zčernal a ztichl.';
    renderPanelSetup();
  }

  /* obnovení spojení s panelem, když se druhá obrazovka sekne nebo nereaguje */
  function reconnectPanel() {
    if (!panelIsOpen()) return;
    sendToPanel({ type: 'menu-hello' });
    setTimeout(() => {
      if (state.key) sendToPanel({ type: 'show', key: state.key, mode: state.mode });
      else sendToPanel({ type: 'blank' });
      sendToPanel({ type: 'volume', volume: state.volume });
    }, 300);
    panelNote = 'Připojení panelu obnoveno.';
    renderPanelSetup();
  }

  /* návrat k jedné obrazovce: panel zavřít, zapomenout režim menu a načíst tabuli */
  function resetToSingle() {
    closePanelWindow();
    leaveMenuMode();
  }

  /* panel se ozval, nebo naopak zmizel – menu to musí vědět, i když se settings nezavřou */
  function checkPanelAlive() {
    if (state.panel) return;
    const open = panelIsOpen();
    if (open === state.panelConnected) return;
    state.panelConnected = open;
    if (open) enterMenuMode();
    renderPanelSetup();
    renderAudio();
  }

  function renderPanelSetup(note) {
    if (note != null) panelNote = note;
    const status = $('panelState');
    const msg = $('panelMsg');
    const openBtn = $('panelOpen');
    const closeBtn = $('panelClose');
    const blankBtn = $('panelBlank');
    const reconnectBtn = $('panelReconnect');
    const resetBtn = $('panelReset');
    if (!status) return;
    const open = state.panelConnected || panelIsOpen();
    /* panel se dřív ozval, ale teď mlčí – spojení drhne */
    const stale = !!state.panelConnected && !panelIsOpen();
    const badge = $('screenBadge');
    if (badge) {
      badge.textContent = isMenuMode() ? (open ? 'menu + panel' : 'menu') : 'jedna obrazovka';
      badge.className = 'set-chip ' + (open ? 'is-on' : 'is-off');
    }
    status.textContent = stale ? 'neodpovídá' : (open ? 'běží' : (isMenuMode() ? 'zavřený' : 'vypnutý'));
    status.className = 'set-chip ' + (stale ? 'is-warn' : (open ? 'is-on' : 'is-off'));
    if (openBtn) openBtn.hidden = open;
    if (closeBtn) closeBtn.hidden = !open;
    if (blankBtn) blankBtn.hidden = !open;
    if (reconnectBtn) reconnectBtn.hidden = !open;
    if (resetBtn) resetBtn.hidden = !isMenuMode();
    if (msg) {
      msg.textContent = stale
        ? 'Panel přestal odpovídat. Zkuste Obnovit připojení, nebo otevřete panel znovu.'
        : open
        ? 'Panel běží na druhé obrazovce. Ovládá ho tohle menu a hlasitost platí hned.'
        : (panelNote || (isMenuMode()
          ? 'Panel není otevřený – na druhé obrazovce nic neběží. Otevřete ho tlačítkem výš.'
          : 'Panel je vypnutý – tabule běží na této obrazovce.'));
      msg.className = 'set-state' + (panelNote && !open ? ' err' : '');
    }
    if (open) panelNote = '';
  }

  function initPanel() {
    initChannel();
    state.menuAliveAt = Date.now();
    markPanelAlive();
    sendToPanel({ type: 'panel-hello', key: state.key, mode: state.mode });
    setInterval(() => {
      markPanelAlive();
      sendToPanel({ type: 'panel-alive', key: state.key, mode: state.mode, volume: state.volume });
    }, PANEL_PING_MS);
    if (state.key) revealBoard();
  }

  /* zvuk smí hrát jen jedno okno – panel, pokud existuje.
     Menu, které žádný panel nemá, je jediné okno s tabulí: tam zvuk patří taky,
     jinak by tabule na počítači zůstala němá. */
  function audioAllowed() {
    if (state.demo) return false; /* ukázka v prezentaci je bez zvuku */
    if (state.panel) return true;
    if (!isMenuMode()) return true;
    return !panelIsOpen();
  }

  /* ---------------- výběr stanice ---------------- */
  function loadStations() {
    return fetch('/api/stations', { cache: 'no-store' })
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((map) => {
        state.stations = Object.keys(map).map((key) => ({ key, name: map[key] }));
        const count = $('stationCount');
        if (count) {
          count.hidden = false;
          count.textContent = state.stations.length.toLocaleString('cs-CZ') + ' stanic';
        }
        renderSuggestions();
        /* stanice převzatá z panelu má konečně jméno */
        updateMenuHint();
        renderSettings();
        scheduleRotation();
      })
      .catch(() => {
        $('pickerHint').textContent = 'Seznam stanic se nepodařilo načíst. Spusťte prosím aplikaci přes server (node server.mjs).';
      });
  }

  /* dvě slova můžou být v libovolném pořadí a jedno písmeno může chybět:
     „hlavni praha" i „praha hlavni" najdou Prahu hlavní nádraží. */
  function near(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (i === a.length && i === b.length) return true;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
    if (a.length > b.length) return a.slice(i + 1) === b.slice(i);
    return a.slice(i) === b.slice(i + 1);
  }

  function searchStations(query) {
    const q = fold(query);
    if (!q) {
      const preferred = state.name ? [state.name] : [];
      const rest = state.stations.filter((s) => !preferred.includes(s.name)).slice(0, 8);
      return state.stations.filter((s) => preferred.includes(s.name)).concat(rest);
    }
    const tokens = q.split(' ').filter(Boolean);
    const scored = [];
    state.stations.forEach((s) => {
      const name = fold(s.name);
      const words = name.split(/[\s\-–()]+/).filter(Boolean);
      let total = 0;
      for (let t = 0; t < tokens.length; t++) {
        const tok = tokens[t];
        let best = 0;
        if (name.indexOf(tok) === 0) best = 5;
        else if (name.indexOf(tok) !== -1) best = 4;
        else {
          for (let w = 0; w < words.length; w++) {
            if (words[w].indexOf(tok) === 0) { best = 3; break; }
          }
          if (!best && tok.length >= 4) {
            for (let w = 0; w < words.length; w++) {
              if (near(words[w], tok)) { best = 2; break; }
            }
          }
        }
        if (!best) return;
        total += best;
      }
      /* kratší název = těsnější shoda, proto se odečítá délka */
      scored.push({ station: s, score: total * 100 - name.length });
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 9).map((x) => x.station);
  }

  /* dlaždice oblíbených a nedávných stanic – klik hned zapne tabuli */
  function tileHtml(st, kind, num) {
    return '<button type="button" class="tile' + (state.key === st.key ? ' is-current' : '') + '"' +
      ' data-tile-key="' + esc(st.key) + '" data-tile-name="' + esc(st.name) + '"' +
      ' title="' + esc(st.name) + '">' +
      (num ? '<span class="tile-key" aria-hidden="true">' + num + '</span>' : '') +
      '<span class="tile-name">' + esc(st.name) + '</span>' +
      '<span class="tile-kind">' + (kind === 'fav' ? 'oblíbená' : 'nedávná') + '</span>' +
      '</button>';
  }

  function renderTiles() {
    const favBox = $('favTiles');
    if (!favBox) return;
    const chip = $('tilesChip');
    const hint = $('tilesHint');
    const favs = state.settings.fav ? favorites() : [];
    if (chip) {
      chip.textContent = favs.length ? favs.length + ' stanic' : 'prázdné';
      chip.className = 'set-chip ' + (favs.length ? 'is-on' : 'is-off');
    }
    if (favs.length) {
      favBox.innerHTML = favs.slice(0, 8).map((st, i) => tileHtml(st, 'fav', i + 1)).join('');
      if (hint) {
        hint.hidden = favs.length <= 8;
        hint.textContent = favs.length > 8 ? 'Zobrazeno 8 z ' + favs.length + '. Všechny najdete v hledání.' : '';
      }
    } else {
      favBox.innerHTML = '<span class="tiles-empty">Hvězdičkou v nabídce přidáte stanici sem.</span>';
      if (hint) hint.hidden = true;
    }
    const recentBox = $('recentTiles');
    const recents = state.settings.fav
      ? state.recentKeys.map(stationByKey).filter(Boolean).filter((st) => state.favKeys.indexOf(st.key) < 0).slice(0, 4)
      : [];
    if (recentBox) {
      recentBox.hidden = !recents.length;
      recentBox.innerHTML = recents.map((st) => tileHtml(st, 'recent')).join('');
    }
  }

  /* nabídka stanic: při zapnutých oblíbených jdou nahoru oblíbené a nedávné */
  function suggestionList(query) {
    const q = fold(query);
    const base = searchStations(query);
    if (!q && state.settings.fav) {
      const out = [];
      const seen = new Set();
      const push = (station, kind) => {
        if (!station || seen.has(station.key)) return;
        seen.add(station.key);
        out.push({ key: station.key, name: station.name, kind });
      };
      state.favKeys.forEach((key) => push(stationByKey(key), 'fav'));
      state.recentKeys.forEach((key) => push(stationByKey(key), 'recent'));
      base.forEach((station) => push(station, ''));
      return out.slice(0, 9);
    }
    return base.map((station) => ({
      key: station.key,
      name: station.name,
      kind: state.settings.fav && isFav(station.key) ? 'fav' : ''
    }));
  }

  function renderSuggestions() {
    const list = $('stationSuggest');
    const hint = $('pickerHint');
    state.results = suggestionList($('stationSearch').value);
    if (!state.results.length) {
      list.innerHTML = '<li class="empty">Stanici jsme nenašli. Zkuste jiný začátek názvu.</li>';
      state.active = -1;
      hint.textContent = state.stations.length ? 'Seznam obsahuje ' + state.stations.length + ' stanic.' : 'Načítám seznam stanic…';
      return;
    }
    if (state.active < 0 || state.active >= state.results.length) state.active = 0;
    list.innerHTML = state.results.map((s, i) => {
      const fav = isFav(s.key);
      const tags = (s.kind === 'fav' ? '<span class="pill pill-fav">oblíbená</span>' : '') +
        (s.kind === 'recent' ? '<span class="pill pill-recent">nedávná</span>' : '') +
        (state.key === s.key ? '<span class="pill">aktuální</span>' : '');
      return '<li role="presentation"' + (i === state.active ? ' class="active"' : '') + '>' +
        '<button type="button" role="option" aria-selected="' + (i === state.active) + '"' +
        ' class="' + (i === state.active ? 'active' : '') + '" data-key="' + esc(s.key) + '" data-name="' + esc(s.name) + '">' +
        '<span>' + esc(s.name) + '</span>' +
        (tags ? '<span class="pick-tags">' + tags + '</span>' : '') +
        '</button>' +
        (state.settings.fav
          ? '<button type="button" class="fav' + (fav ? ' is-on' : '') + '"' +
            ' data-fav-key="' + esc(s.key) + '" aria-pressed="' + fav + '"' +
            ' aria-label="' + (fav ? 'Odebrat z oblíbených: ' : 'Přidat do oblíbených: ') + esc(s.name) + '"' +
            ' title="' + (fav ? 'Odebrat z oblíbených' : 'Přidat do oblíbených') + '">' +
            '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
              '<path d="M12 3.2l2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.9-5.4 2.9 1-6L3.2 9.6l6.1-.9z"/>' +
            '</svg></button>'
          : '') +
        '</li>';
    }).join('');
    hint.textContent = state.stations.length
      ? 'Nalezeno ' + state.results.length + ' z ' + state.stations.length + ' stanic. Šipkami vybíráte, Enter potvrdí.'
      : 'Načítám seznam stanic…';
  }

  /* klávesová nápověda se přesunula přímo pod kroky, kde se zrovna ovládá */
  function renderKeyHints(step) {
    const box = $('pickerKeys');
    if (!box) return;
    const main = step === 'mode'
      ? '<kbd>←</kbd><kbd>→</kbd> výběr režimu'
      : step === 'station'
        ? '<kbd>↑</kbd><kbd>↓</kbd> výběr stanice'
        : 'stav tabule';
    const digits = step === 'station' || step === 'board'
      ? '<span><kbd>1</kbd>–<kbd>9</kbd> dlaždice</span>'
      : '';
    box.innerHTML =
      '<span>' + main + '</span>' +
      digits +
      '<span><kbd>Enter</kbd> potvrdit</span>' +
      '<span><kbd>Esc</kbd> zavřít</span>' +
      '<span><kbd>S</kbd> menu · <kbd>M</kbd> odjezdy/příjezdy · <kbd>F</kbd> celá obrazovka</span>';
  }

  function modeButtons() {
    return Array.prototype.slice.call($('modeStep').querySelectorAll('.mode-btn'));
  }

  function selectedModeButton() {
    return $('modeStep').querySelector('.mode-btn.is-selected') || modeButtons()[0] || null;
  }

  /* šipky nahoru/dolů přepínají výběr režimu – proužek se posouvá u obou karet */
  function selectMode(dir) {
    const btns = modeButtons();
    if (!btns.length) return;
    const at = Math.max(0, btns.indexOf(selectedModeButton()));
    const next = (at + dir + btns.length) % btns.length;
    btns.forEach((btn, i) => btn.classList.toggle('is-selected', i === next));
    btns[next].focus();
  }

  /* menu má tři viditelné kroky: režim → stanice → tabule */
  const MENU_STEPS = ['mode', 'station', 'board'];
  let menuStep = 'mode';

  function currentMenuStep() {
    return menuStep;
  }

  function setStep(step) {
    menuStep = MENU_STEPS.indexOf(step) >= 0 ? step : 'mode';
    const at = MENU_STEPS.indexOf(menuStep);
    Array.prototype.forEach.call(document.querySelectorAll('[data-step-panel]'), (panel) => {
      panel.hidden = panel.getAttribute('data-step-panel') !== menuStep;
    });
    Array.prototype.forEach.call(document.querySelectorAll('.picker-step'), (btn) => {
      const i = MENU_STEPS.indexOf(btn.getAttribute('data-step'));
      btn.classList.toggle('is-active', i === at);
      btn.classList.toggle('is-done', i < at);
      if (i === at) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
    });
    const sub = $('pickerSubtitle');
    if (menuStep === 'mode') {
      if ($('pickerTitle')) $('pickerTitle').textContent = 'Jakou tabuli chcete?';
      if (sub) sub.textContent = 'Krok 1 ze 3 · Vyberte odjezdy, nebo příjezdy.';
    } else if (menuStep === 'station') {
      if ($('pickerTitle')) $('pickerTitle').textContent = 'Kterou stanici zobrazit?';
      if (sub) sub.textContent = 'Krok 2 ze 3 · Napište stanici, nebo klikněte na dlaždici.';
    } else {
      if ($('pickerTitle')) $('pickerTitle').textContent = 'Tabule a nastavení';
      if (sub) sub.textContent = 'Krok 3 ze 3 · Co běží na tabuli, nastavení a stav.';
    }
    renderKeyHints(menuStep);
    const body = $('stationPicker').querySelector('.picker-body');
    if (body) body.scrollTop = 0;
  }

  function showModeStep() {
    setStep('mode');
    const input = $('stationSearch');
    if (input && input === document.activeElement) input.blur();
    Array.prototype.forEach.call($('modeStep').querySelectorAll('.mode-btn'), (btn) => {
      btn.classList.toggle('is-selected', btn.dataset.mode === state.mode);
    });
    renderTiles();
  }

  function showStationStep() {
    setStep('station');
    renderTiles();
    renderSuggestions();
    const input = $('stationSearch');
    if (input && !state.panel) setTimeout(() => input.focus(), 70);
  }

  function showCurrentStep() {
    if (!$('currentStep')) return;
    setStep('board');
    const found = state.stations.filter((s) => s.key === state.key)[0];
    if ($('currentBoardName')) $('currentBoardName').textContent = (found && found.name) || state.name || state.key;
    if ($('currentBoardMode')) $('currentBoardMode').textContent = state.mode === 'arr' ? 'příjezdy' : 'odjezdy';
    renderTiles();
  }

  function openPicker() {
    /* panel žádné menu nemá – ovládá se z okna na monitoru PC */
    if (state.panel) return;
    const box = $('stationPicker');
    box.classList.add('open');
    box.setAttribute('aria-hidden', 'false');
    const card = box.querySelector('.picker-card');
    if (card) card.scrollTop = 0;
    const body = box.querySelector('.picker-body');
    if (body) body.scrollTop = 0;
    $('stationSearch').value = '';
    renderTiles();
    if (state.key) showStationStep(); else showModeStep();
    updateMenuHint();
    renderAppStatus();
  }

  function closePicker(silent) {
    /* v režimu menu se okno nezavírá – menu zůstává na obrazovce PC */
    if (!silent && isMenuMode()) return;
    const wasOpen = pickerOpen();
    $('stationPicker').classList.remove('open');
    $('stationPicker').setAttribute('aria-hidden', 'true');
    /* zavřené menu bez výběru vrátí panel k tomu, co na něm běželo */
    if (!silent && wasOpen && panelIsOpen()) answerPanel();
  }

  /* po výběru stanice řekne menu, co právě běží na panelu */
  function updateMenuHint() {
    if (!isMenuMode()) return;
    const sub = $('pickerSubtitle');
    if (!sub) return;
    const found = state.stations.filter((s) => s.key === state.key)[0];
    sub.textContent = state.key
      ? 'Na panelu běží ' + ((found && found.name) || state.name || state.key) +
        ' · ' + (state.mode === 'arr' ? 'příjezdy' : 'odjezdy')
      : 'Vyberte odjezdovou nebo příjezdovou tabuli.';
  }

  /* jedno místo, kde se stanice opravdu přepne – používá ho menu i panel */
  function showBoard(key, mode, name) {
    if (!key) return;
    rememberStation(String(key));
    /* přechod na jinou tabuli: nejdřív fade-out, pak výměna a fade-in */
    const switching = !!state.key && (String(key) !== state.key || (mode === 'arr' ? 'arr' : 'dep') !== state.mode);
    const apply = () => {
      state.key = String(key);
      state.name = name || '';
      state.mode = mode === 'arr' ? 'arr' : 'dep';
      state.rows = [];
      state.signature = '';
      state.large = false;
      state.loaded = false;
      state.failAt = 0;
      state.lastOkAt = 0;
      state.drift = false;
      setMode(state.mode);
      syncAudio();
      renderRows();
      updateBlank();
      revealBoard();
      setStatus('', 'Načítám data ze Správy železnic…');
      startPolling();
      scheduleRotation();
    };
    if (switching && !systemStill()) {
      const el = document.querySelector('.kiosk');
      if (el) {
        el.classList.remove('is-reveal');
        el.classList.add('is-switching');
      }
      setTimeout(() => {
        const el2 = document.querySelector('.kiosk');
        if (el2) el2.classList.remove('is-switching');
        apply();
      }, 320);
    } else {
      apply();
    }
  }

  /* panel bez vybrané stanice: černá obrazovka, žádné dotazy */
  function clearBoard() {
    state.key = '';
    state.name = '';
    if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
    state.rows = [];
    state.signature = '';
    state.loaded = false;
    state.lastOkAt = 0;
    state.dataFromCache = false;
    stopAudio();
    setMode(state.mode);
    renderRows();
    updateBlank();
    setStatus('', '');
    document.title = (state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy') + ' · Správa železnic';
  }

  function updateBlank() {
    document.body.classList.toggle('is-blank', !!state.panel && (!state.key || state.menuMissing));
  }

  /* nová stanice (nebo návrat z černé) se rozsvítí plynule, ne skokem */
  let revealTimer = null;
  function revealBoard() {
    const el = document.querySelector('.kiosk');
    if (!el || systemStill()) return;
    el.classList.remove('is-reveal');
    void el.offsetWidth;
    el.classList.add('is-reveal');
    if (revealTimer) clearTimeout(revealTimer);
    revealTimer = setTimeout(() => {
      revealTimer = null;
      el.classList.remove('is-reveal');
    }, 1700);
  }

  function chooseStation(key, name) {
    if (!key) return;
    rememberStation(String(key));
    if (isMenuMode()) {
      /* menu tabuli nezobrazuje – jen si zapamatuje volbu a pošle ji panelu */
      state.key = String(key);
      state.name = name || '';
      state.rows = [];
      state.signature = '';
      state.loaded = false;
      state.lastOkAt = 0;
      if (state.pollTimer) { clearTimeout(state.pollTimer); state.pollTimer = null; }
      stopAudio();
      renderRows();
      sendToPanel({ type: 'show', key: state.key, mode: state.mode });
      renderSuggestions();
      updateMenuHint();
      showCurrentStep();
      return;
    }
    showBoard(key, state.mode, name);
    closePicker(true);
    sendToPanel({ type: 'show', key: key, mode: state.mode });
    /* menu zůstává ovládacím oknem na monitoru PC, fullscreen má smysl jen bez panelu */
    if (!panelIsOpen()) requestFullscreen();
  }

  function requestFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || !el.requestFullscreen) return;
    const res = el.requestFullscreen();
    if (res && res.catch) res.catch(() => { /* prohlížeč fullscreen nepovolil */ });
  }

  /* ---------------- stavový řádek ---------------- */
  function setStatus(kind, text) {
    const el = $('kStatus');
    el.textContent = text;
    el.className = kind === 'err' ? 'err' : 'ok';
  }

  /* výpadek se v patičce objeví až po minutě bez čerstvých dat;
     dokud tabule nemá co zobrazit, zůstane u ní „Načítám…“ */
  function setOutageStatus(text) {
    const since = state.lastOkAt || state.startedAt;
    const age = since ? Date.now() - since : Infinity;
    if (age < QUIET_MS) {
      if (!state.rows.length) setStatus('', 'Načítám data ze Správy železnic…');
      else setStatus('', '');
      return;
    }
    setStatus('err', text);
  }

  /* ---------------- stav aplikace v hlavním menu ---------------- */
  function ageText(sec) {
    if (sec < 60) return sec + ' s';
    const min = Math.floor(sec / 60);
    if (min < 60) return min + ' min';
    return Math.floor(min / 60) + ' h ' + (min % 60) + ' min';
  }

  /* kiosk, který dlouho nedostal čerstvá data, se sám reloadne – na zdi by jinak
     zůstal zamrzlý stav až do ručního zásahu; reload nejvýš jednou za 10 minut */
  function reloadIfStale() {
    if (!state.kiosk || !state.key || !state.lastOkAt) return;
    if (Date.now() - state.lastOkAt < STALE_RELOAD_MS) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0; } catch (e) { last = 0; }
    if (last && Date.now() - last < STALE_RELOAD_MS) return;
    try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch (e) { /* ignore */ }
    location.reload();
  }

  /* verze, stáří posledních dat a online/offline – schované v „Stav a nastavení“ */
  function renderAppStatus() {
    const el = $('appStatus');
    if (!el || !$('pickerMore').open || !$('stationPicker').classList.contains('open')) return;
    /* stav vysílání (běží / ticho / chyba) a panelu se v otevřeném menu obnovuje každou vteřinu */
    renderAudio();
    renderPanelSetup();
    applyDim();
    const online = navigator.onLine !== false && !state.dataFromCache;
    let data = 'zatím žádná';
    if (state.loaded && state.lastOkAt) {
      const sec = Math.max(0, Math.round((Date.now() - state.lastOkAt) / 1000));
      data = hhmmss(new Date(state.lastOkAt)) + ' · ' + (sec < 3 ? 'právě teď' : 'před ' + ageText(sec));
    }
    el.innerHTML =
      '<span class="st-item"><b>Verze</b> v' + esc(APP_RELEASE) + ' · ' + esc(APP_BUILD) + '</span>' +
      '<span class="st-item"><b>Poslední data</b> ' + esc(data) + '</span>' +
      '<span class="st-item' + (online ? '' : ' st-off') + '"><i class="st-dot"></i>' +
      (online ? 'Online' : (state.dataFromCache ? 'Offline · data z paměti' : 'Offline')) + '</span>' +
      '<span class="st-item"><b>Řádků</b> ' + state.rows.length + '</span>';
    renderDiagnostics();
    renderUpdate();
    loadHealth();
  }

  /* diagnostika: odkud data jdou, jak jsou stará a jestli se nerozešly hodiny */
  function renderDiagnostics() {
    const diag = $('appDiag');
    if (!diag) return;
    const health = state.health;
    const source = health && health.source;
    const items = [];
    items.push('<span class="st-line"><b>Odezva serveru</b> ' +
      (state.lastLatency ? state.lastLatency + ' ms' : '—') + '</span>');
    items.push('<span class="st-line"><b>Hodiny</b> ' +
      (state.skew === 0
        ? 'v souladu se serverem'
        : 'srovnáno o ' + Math.round(state.skew / 1000) + ' s') + '</span>');
    items.push('<span class="st-line"><b>Zdroj dat</b> ' + (source
      ? (health.ok
        ? 'v pořádku · ' + (source.rows == null ? '?' : source.rows) + ' spojů' +
          (source.ms == null ? '' : ' · ' + source.ms + ' ms')
        : 'chyba' + (source.drift
          ? ' · tabule SŽ změnila vzhled'
          : source.error ? ' · ' + esc(source.error) : ''))
      : 'nezjištěno') + '</span>');
    items.push('<span class="st-line"><b>Offline kopie</b> ' +
      (navigator.serviceWorker && navigator.serviceWorker.controller ? 'aktivní' : 'neaktivní') + '</span>');
    if (state.drift) items.push('<span class="st-line st-warn"><b>Pozor</b> data ze SŽ nejdou přečíst</span>');
    if (source && source.empty && health.ok) {
      items.push('<span class="st-line st-warn"><b>Pozor</b> zdroj vrací 0 spojů</span>');
    }
    diag.innerHTML = items.join('');
  }

  /* zdraví zdroje se ptáme jen v otevřeném nastavení a nejvýš jednou za 15 s */
  function loadHealth() {
    if (state.healthAt && Date.now() - state.healthAt < 15000) return;
    state.healthAt = Date.now();
    fetch('/api/health', { cache: 'no-store' })
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then((res) => {
        state.health = res.body || null;
        state.healthAt = Date.now();
        renderAppStatus();
      })
      .catch(() => {
        state.health = null;
        state.healthAt = Date.now();
      });
  }

  /* ---------------- nová verze na serveru ---------------- */
  /* kiosk může běžet celé dny; bez téhle kontroly by zůstal na starém buildu */
  function checkVersion() {
    fetch(VERSION_URL + '?t=' + Date.now(), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info || !info.release) return;
        const newer = info.release !== APP_RELEASE || (info.build && info.build !== APP_BUILD);
        const before = !!state.update;
        state.update = newer ? info : null;
        /* když už novější verze není (rollback), zrušíme i čekající obnovení */
        if (!newer && autoReloadTimer) {
          clearTimeout(autoReloadTimer);
          autoReloadTimer = null;
        }
        if (newer !== before) renderVersionNote();
      })
      .catch(() => { /* verzi teď nezjistíme – zkusí se příště */ });
  }

  function renderUpdate() {
    const box = $('updateBox');
    const msg = $('updateMsg');
    if (!box) return;
    box.hidden = !state.update;
    if (state.update && msg) {
      msg.textContent = 'Na serveru je novější verze v' + state.update.release +
        '. Obnovením stránky se načte.';
    }
  }

  /* na tabuli v patičce, v menu tlačítko; kiosk se stanicí v adrese se obnoví sám */
  function renderVersionNote() {
    renderUpdate();
    const el = $('kUpdate');
    if (el) {
      el.hidden = !state.update;
      el.textContent = state.update ? 'Nová verze v' + state.update.release + ' – stiskněte R' : '';
    }
    if (state.update) autoReloadOnce();
  }

  let autoReloadTimer = null;

  function autoReloadOnce() {
    /* kiosk, který má stanici v adrese, se po nasazení sám přepne na novou verzi;
       bez stanice v adrese by po obnovení zčernal, proto ho obnoví až obsluha */
    if (!state.kiosk || state.panel || !state.urlKey || autoReloadTimer) return;
    let done = '';
    try { done = sessionStorage.getItem(UPDATE_RELOAD_KEY) || ''; } catch (e) { done = ''; }
    if (done === state.update.release) return;
    try { sessionStorage.setItem(UPDATE_RELOAD_KEY, state.update.release); } catch (e) { /* ignore */ }
    autoReloadTimer = setTimeout(() => {
      autoReloadTimer = null;
      location.reload();
    }, 30000);
  }

  function reloadForUpdate() {
    if (autoReloadTimer) { clearTimeout(autoReloadTimer); autoReloadTimer = null; }
    location.reload();
  }

  /* Jedna klávesa přepne odjezdy a příjezdy – bez chození do menu. */
  function switchMode() {
    setMode(state.mode === 'arr' ? 'dep' : 'arr');
    state.rows = [];
    state.signature = '';
    state.loaded = false;
    state.drift = false;
    renderRows();
    announce(state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy');
    if (state.key && !isMenuMode()) {
      setStatus('', 'Načítám data ze Správy železnic…');
      startPolling();
    }
  }

  /* ---------------- načítání dat ---------------- */
  function loadBoard() {
    if (!state.key || isMenuMode()) return;
    const requestedAt = Date.now();
    /* kiosk se hlásí serveru (kiosk=1), aby /api/health ukázalo, že tabule opravdu běží;
       jede to po stejných požadavcích jako data, takže to nestojí žádný dotaz navíc */
    fetch('/api/board?key=' + encodeURIComponent(state.key) + '&mode=' + state.mode +
      (state.kiosk ? '&kiosk=1&audio=' + audioStatusParam() : ''), { cache: 'no-store' })
      .then((r) => {
        /* offline odpověď ze service workeru poznáme podle hlavičky */
        const offline = r.headers.get('X-Tabule-Offline') === '1';
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json().then((data) => ({ data: data, offline: offline }));
      })
      .then((result) => {
        const data = result.data;
        state.dataFromCache = result.offline;
        state.lastLatency = Date.now() - requestedAt;
        /* hodiny tabule srovnáme podle serveru – data nesou čas, kdy je stáhl;
           malé rozdíly (do 2 s) jsou jen zpoždění sítě, ty neřešíme */
        if (!result.offline && !data.error && Number.isFinite(data.fetchedAt)) {
          const skew = data.fetchedAt - Date.now();
          state.skew = Math.abs(skew) >= 2000 ? skew : 0;
        }
        /* 200 + prázdno + nerozpoznaná stránka = SŽ změnila vzhled, ne prázdná stanice */
        state.drift = !!data.drift;
        if (data.station && data.station !== state.name) {
          state.name = data.station;
          document.title = (state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy') + ' · ' + data.station;
          updateTableLabel();
        }
        const rows = data.rows || [];
        if (!data.error && !data.drift) state.loaded = true;
        const sig = JSON.stringify(rows);
        if (sig !== state.signature) {
          state.signature = sig;
          state.rows = rows;
          renderRows({ animate: true });
        } else if (!state.rows.length) {
          /* stanice nemá spoje – hláška se musí překreslit podle stavu sítě */
          renderEmpty();
        }
        /* za dobrá data se počítají jen čerstvá, ne ta vrácená z cache */
        if (!result.offline && !data.error && !data.drift) state.lastOkAt = Date.now();
        /* běžně patička nic nehlásí – jen když data vypadnou nebo jsme offline */
        if (result.offline) {
          setOutageStatus('Offline – poslední načtená data · ' + hhmmss(new Date()));
        } else if (data.drift) {
          setStatus('err', 'Tabule SŽ změnila vzhled – data nejdou přečíst');
          announce('Data ze Správy železnic nejdou přečíst, tabule změnila vzhled.');
        } else if (data.error) {
          setOutageStatus('Výpadek dat – zobrazen poslední stav · ' + hhmmss(new Date(data.fetchedAt || Date.now())));
        } else {
          setStatus('', '');
        }
      })
      .catch((err) => {
        console.error('[tabule] data ze SŽ se nenačetla:', err && err.message ? err.message : err);
        state.failAt = Date.now();
        if (!state.rows.length) renderEmpty();
        setOutageStatus('Data ze SŽ se nenačítají · ' + hhmmss(new Date()));
      })
      .finally(() => {
        /* panel mohl mezitím zčernat nebo se okno změnilo na menu – pak už žádné dotazy */
        if (!state.key || isMenuMode()) return;
        if (state.pollTimer) clearTimeout(state.pollTimer);
        /* skrytá karta (přepnuté okno, uspaný notebook) nic nestahuje;
           po návratu se data načtou hned, ne až v dalším cyklu */
        if (state.hidden) { state.pollTimer = null; return; }
        state.pollTimer = setTimeout(loadBoard, POLL_MS);
      });
  }

  function startPolling() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    /* lastOkAt se nastaví až prvním čerstvým datem – jinak by se výpadek
       po startu hlásil pozdě a „načítám“ by se tvářilo jako dobrá data */
    state.startedAt = Date.now();
    loadBoard();
  }

  /* ---------------- vykreslení ---------------- */
  function trainCell(row) {
    return esc(row.train) + (row.carrier ? '<span class="carrier">' + esc(row.carrier) + '</span>' : '');
  }

  /* klíč řádku – podle něj poznáme, který vlak na tabuli zůstal a který zmizel */
  function buildRows(shown, arrival) {
    const seen = new Map();
    return shown.map((row) => {
      const base = [row.time, row.expected, row.train, row.platform, row.origin, row.dest, row.note].join('\u0001');
      const n = seen.get(base) || 0;
      seen.set(base, n + 1);
      const key = n ? base + '\u0002' + n : base;

      /* samostatný řádek s výlukou (např. když přijde před prvním vlakem) */
      if (!row.time) {
        return {
          key: key,
          cls: 'k-row k-row-note',
          inner: '<div class="k-note" role="cell" title="' + esc(row.note) + '">' + esc(row.note) + '</div>'
        };
      }
      const late = !!row.expected && row.expected !== row.time;
      /* bliká čas, který platí: při zpoždění očekávaný, jinak pravidelný */
      const blinkMs = msToDeparture(late ? row.expected : row.time);
      const blinkAttr = blinkMs == null ? '' : ' data-blink="' + (now() + blinkMs) + '"';
      const timeCell = '<div class="k-time" role="cell"' + (late ? '' : blinkAttr) + '>' + esc(row.time) + '</div>';
      const expCell = '<div class="k-exp' + (late ? ' late' : '') + '" role="cell"' + (late ? blinkAttr : '') + '>' + (late ? esc(row.expected) : '') + '</div>';
      const where = arrival ? row.origin : row.dest;
      const cells = arrival
        ? '<div class="k-dest" role="cell" title="' + esc(where) + '">' + esc(where) + '</div>' +
          '<div class="k-line" role="cell">' + esc(row.line) + '</div>' +
          timeCell + expCell +
          '<div class="k-train" role="cell">' + trainCell(row) + '</div>' +
          '<div class="k-plat" role="cell">' + esc(row.platform) + '</div>'
        : timeCell + expCell +
          '<div class="k-train" role="cell">' + trainCell(row) + '</div>' +
          '<div class="k-line" role="cell">' + esc(row.line) + '</div>' +
          '<div class="k-dest" role="cell" title="' + esc(where) + '">' + esc(where) + '</div>' +
          '<div class="k-via" role="cell">' + esc(row.via) + '</div>' +
          '<div class="k-plat" role="cell">' + esc(row.platform) + '</div>';
      /* výluka / náhradní doprava se zobrazuje pod vlakem přes celou šířku */
      const note = row.note
        ? '<div class="k-note" role="cell" title="' + esc(row.note) + '">' + esc(row.note) + '</div>'
        : '';
      return {
        key: key,
        cls: 'k-row' + (late ? ' is-late' : '') + (note ? ' has-note' : ''),
        inner: cells + note
      };
    });
  }

  /* ---------------- plynulý posun řádků ---------------- */
  const FLIP_MS = 480;

  /* případný nedoběhlý posun zmrazíme na místě, ať měříme skutečnou polohu */
  function freezeRow(el) {
    if (!el.style.transform) return;
    el.style.transition = 'none';
    el.style.transform = '';
    void el.offsetHeight;
  }

  function captureTops(box) {
    const tops = new Map();
    Array.prototype.forEach.call(box.children, (el) => {
      freezeRow(el);
      if (el.dataset.key) tops.set(el.dataset.key, el.getBoundingClientRect().top);
    });
    return tops;
  }

  /* FLIP: řádek, který zůstal, se z původní polohy plynule přesune na novou */
  function playFlip(box, tops) {
    if (!tops.size) return;
    const moved = [];
    Array.prototype.forEach.call(box.children, (el) => {
      const before = tops.get(el.dataset.key);
      if (before == null) return;
      const dy = before - el.getBoundingClientRect().top;
      if (Math.abs(dy) < 0.5) return;
      el.style.transition = 'none';
      el.style.transform = 'translateY(' + dy.toFixed(1) + 'px)';
      moved.push(el);
    });
    if (!moved.length) return;
    void box.offsetHeight;
    moved.forEach((el) => {
      el.style.transition = 'transform ' + FLIP_MS + 'ms cubic-bezier(.22,.61,.36,1)';
      el.style.transform = '';
    });
  }

  /* prázdná tabule: každý stav má vlastní hlášku, ať je poznat rozdíl
     mezi „ještě načítám“, „stanice nemá spoje“ a „data nejdou“ */
  let emptyHtml = '';

  function renderEmpty() {
    const box = $('rows');
    const arrival = state.mode === 'arr';
    const what = arrival ? 'příjezdy' : 'odjezdy';
    const since = state.lastOkAt || state.startedAt;
    const age = since ? Date.now() - since : Infinity;
    let html;
    if (!state.key) {
      html = '<b>Vyberte stanici pro zobrazení tabule.</b>';
    } else if (state.drift) {
      html = '<b>Tabule SŽ změnila vzhled</b>' +
        '<span class="k-empty-sub">Data nejdou přečíst – aplikace potřebuje úpravu. Tabule zkouší dál.</span>';
    } else if (!state.loaded && age < QUIET_MS) {
      html = '<b>Načítám ' + what + '…</b>';
    } else if (!state.loaded) {
      html = '<b>Data ze SŽ se nenačítají</b>' +
        '<span class="k-empty-sub">Zkouším to dál · naposledy ' +
        esc(hhmmss(new Date(state.failAt || Date.now()))) + '</span>';
    } else {
      html = '<b>V tuto chvíli nejsou žádné ' + what + '.</b>' +
        '<span class="k-empty-sub">Tabule se aktualizuje každou vteřinu, spoj se objeví sám.</span>';
    }
    if (html === emptyHtml && box.children.length === 1) return;
    emptyHtml = html;
    box.classList.remove('is-full');
    box.innerHTML = '<div class="k-empty">' + html + '</div>';
  }

  function renderRows(opts) {
    const box = $('rows');
    const arrival = state.mode === 'arr';
    const animate = !!(opts && opts.animate);
    if (!state.rows.length) {
      renderEmpty();
      return;
    }
    emptyHtml = '';

    /* velká stanice posílá desítky spojů – na tabuli jich pak může být víc */
    const feedTrains = state.rows.reduce((n, row) => n + (row.time ? 1 : 0), 0);
    if (feedTrains >= BIG_STATION_ROWS) state.large = true;
    const maxRows = state.large ? MAX_ROWS_BIG : MAX_ROWS;

    /* omezíme počet vlaků na maxRows; výlukové řádky patří k vlaku, takže je nepočítáme */
    const shown = [];
    let trains = 0;
    let capped = false;
    for (let r = 0; r < state.rows.length; r++) {
      const row = state.rows[r];
      if (row.time) {
        if (trains >= maxRows) { capped = true; break; }
        trains++;
      }
      shown.push(row);
    }

    const entries = buildRows(shown, arrival);

    /* odkud řádky startují – díky tomu se po zmizení vlaku posunou plynule;
       když je posun v menu vypnutý, řádky se jen přeskládají */
    const tops = animate && state.flip ? captureTops(box) : null;

    /* překreslujeme po řádcích: co zůstalo, zůstane i v DOM, co zmizelo, odebereme */
    const existing = new Map();
    Array.prototype.slice.call(box.children).forEach((el) => {
      const key = el.dataset.key;
      if (!key || existing.has(key)) { el.remove(); return; }
      existing.set(key, el);
    });
    const wanted = new Set();
    entries.forEach((e) => wanted.add(e.key));
    existing.forEach((el, key) => {
      if (!wanted.has(key)) { el.remove(); existing.delete(key); }
    });

    const nodes = entries.map((e) => {
      const el = existing.get(e.key);
      if (!el) {
        const fresh = document.createElement('div');
        fresh.dataset.key = e.key;
        fresh.dataset.html = e.inner;
        fresh.className = e.cls + ' k-enter';
        fresh.setAttribute('role', 'row');
        fresh.innerHTML = e.inner;
        fresh.addEventListener('animationend', () => fresh.classList.remove('k-enter'));
        return fresh;
      }
      if (el.dataset.html !== e.inner) {
        el.dataset.html = e.inner;
        el.innerHTML = e.inner;
      }
      const cls = e.cls + (el.classList.contains('k-enter') ? ' k-enter' : '');
      if (el.className !== cls) el.className = cls;
      return el;
    });
    nodes.forEach((el, i) => {
      const at = box.children[i];
      if (at !== el) box.insertBefore(el, at || null);
    });

    box.classList.remove('is-full');
    /* v měřicím režimu mají řádky svou přirozenou výšku – podle ní poznáme, kolik se jich vejde */
    box.classList.add('k-measure');

    /* na obrazovku se vejde tolik řádků, kolik se jich sem skutečně vejde
       – žádné stránkování, žádné převracení na další stranu */
    const kids = Array.prototype.slice.call(box.children);
    const limit = box.clientHeight;
    let used = 0;
    let fit = 0;
    for (let i = 0; i < kids.length; i++) {
      const h = kids[i].getBoundingClientRect().height;
      if (used + h > limit + 0.5) break;
      used += h;
      fit++;
    }
    if (fit < kids.length) {
      kids.slice(Math.max(1, fit)).forEach((el) => el.remove());
    }
    box.classList.remove('k-measure');
    /* pokud řádky vyplňují obrazovku, roztáhnou se přesně do její výšky */
    if (fit >= kids.length && (capped || used >= limit * 0.82)) box.classList.add('is-full');

    /* pojistka: po konečném roztažení se nic nesmí oříznout ani přetéct;
       kdyby se poslední řádek nevešel, ubere se a roztažení zůstane zachované */
    for (let guard = 0; guard < 12; guard++) {
      const rows = Array.prototype.slice.call(box.children);
      if (rows.length <= 1) break;
      const clipped = rows.some((el) => el.scrollHeight > el.clientHeight + 2);
      /* skutečné (nezaokrouhlené) výšky – animace posunu výšku nemění, zato zaokrouhlení
         offsetHeight by u plné tabule dělalo falešné přetečení o pár pixelů */
      const usedH = rows.reduce((n, el) => n + el.getBoundingClientRect().height, 0);
      const spilled = usedH > box.clientHeight + 2;
      if (!clipped && !spilled) break;
      rows[rows.length - 1].remove();
    }
    playFlip(box, tops);
    updateBlink();
  }

  /* ---------------- ovládání ---------------- */
  function confirmPick() {
    if (state.results[state.active]) {
      chooseStation(state.results[state.active].key, state.results[state.active].name);
    }
  }

  function bindUI() {
    const input = $('stationSearch');
    /* krátké zpoždění při psaní: hledání nad 2689 stanicemi neseká klávesnici */
    let searchTimer = null;
    input.addEventListener('input', () => {
      state.active = 0;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { searchTimer = null; renderSuggestions(); }, 60);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!state.results.length) return;
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        state.active = (state.active + dir + state.results.length) % state.results.length;
        renderSuggestions();
        const act = $('stationSuggest').querySelector('button.active');
        if (act) act.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter') { e.preventDefault(); confirmPick(); return; }
      if (e.key === 'Escape') closePicker();
    });

    $('stationSuggest').addEventListener('click', (e) => {
      /* hvězdička je vedle tlačítka stanice – nesmí se splést s výběrem */
      const fav = e.target.closest('button[data-fav-key]');
      if (fav) { toggleFav(fav.dataset.favKey); return; }
      const btn = e.target.closest('button[data-key]');
      if (btn) chooseStation(btn.dataset.key, btn.dataset.name);
    });
    $('pickerConfirm').addEventListener('click', confirmPick);
    $('pickerSkip').addEventListener('click', closePicker);
    if ($('pickerBack')) $('pickerBack').addEventListener('click', showModeStep);
    if ($('pickerBackMode')) $('pickerBackMode').addEventListener('click', showModeStep);
    if ($('pickerBackStation')) $('pickerBackStation').addEventListener('click', showStationStep);
    /* kroky v liště jdou kliknout – třeba skočit rovnou na nastavení */
    Array.prototype.forEach.call(document.querySelectorAll('.picker-step'), (btn) => {
      btn.addEventListener('click', () => {
        const step = btn.getAttribute('data-step');
        if (step === 'mode') showModeStep();
        else if (step === 'station') showStationStep();
        else showCurrentStep();
      });
    });

    /* dlaždice oblíbených a nedávných stanic */
    ['favTiles', 'recentTiles'].forEach((id) => {
      const box = $(id);
      if (!box) return;
      box.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-tile-key]');
        if (!btn) return;
        chooseStation(btn.dataset.tileKey, btn.dataset.tileName);
      });
    });
    /* záložky nastavení */
    Array.prototype.forEach.call(document.querySelectorAll('.picker-tab'), (btn) => {
      btn.addEventListener('click', () => selectSettingsTab(btn.dataset.tab));
    });
    /* nastavení v menu: vypínač animace posunu (ovládá se Tabem a mezerníkem) */
    $('optFlip').addEventListener('change', (e) => setFlip(e.target.checked));

    /* nová nastavení: oblíbené stanice, střídání a noční ztlumení */
    const on = (id, evt, fn) => {
      const el = $(id);
      if (el) el.addEventListener(evt, fn);
    };
    on('optFav', 'change', (e) => {
      state.settings.fav = e.target.checked;
      saveSettings();
      readStations();
      if (!rotateSelected().length) state.settings.rotateKeys = state.favKeys.slice();
      saveSettings();
      saveStations();
      renderSettings();
      renderSuggestions();
      scheduleRotation();
    });
    on('optRotate', 'change', (e) => {
      state.settings.rotate = e.target.checked;
      /* zapnutí střídání bez výběru bere všechny oblíbené stanice */
      if (state.settings.rotate && !rotateSelected().length) {
        state.settings.rotateKeys = state.favKeys.slice();
      }
      saveSettings();
      renderSettings();
      scheduleRotation();
    });
    on('rotateList', 'change', (e) => {
      const input = e.target.closest('input[data-rotate-key]');
      if (!input) return;
      const key = input.getAttribute('data-rotate-key');
      const sel = rotateSelected();
      const at = sel.indexOf(key);
      if (input.checked && at < 0) sel.push(key);
      else if (!input.checked && at >= 0) sel.splice(at, 1);
      /* pořadí střídání drží pořadí oblíbených, ne pořadí klikání */
      state.settings.rotateKeys = state.favKeys.filter((k) => sel.indexOf(k) >= 0);
      saveSettings();
      renderSettings();
      scheduleRotation();
    });
    on('optRotateEvery', 'change', (e) => {
      const sec = Number(e.target.value);
      state.settings.rotateSec = [30, 60, 300].indexOf(sec) >= 0 ? sec : 60;
      saveSettings();
      renderSettings();
      scheduleRotation();
    });
    on('optDim', 'change', (e) => {
      state.settings.dim = e.target.checked;
      saveSettings();
      renderSettings();
    });
    on('optDimFrom', 'change', (e) => {
      if (minutesOfDay(e.target.value) == null) return renderSettings();
      state.settings.dimFrom = e.target.value;
      saveSettings();
      renderSettings();
    });
    on('optDimTo', 'change', (e) => {
      if (minutesOfDay(e.target.value) == null) return renderSettings();
      state.settings.dimTo = e.target.value;
      saveSettings();
      renderSettings();
    });
    on('updateBtn', 'click', reloadForUpdate);
    /* hlasitost jde z menu a na tabuli klávesami +/−, mění se za chodu */
    $('optVolume').addEventListener('input', (e) => setVolume(e.target.value));
    /* na mobilech, kde prohlížeč zablokoval autoplay se zvukem, uživatel zvuk
       odemkne jedním kliknutím (synchronní playVideo/unMute v rámci gesta) */
    const unlockBtn = $('audioUnlock');
    if (unlockBtn) {
      unlockBtn.addEventListener('click', () => {
        state.audioError = '';
        audioRetries = 0;
        audioRetryAt = 0;
        audioRetryArmed = false;
        /* přehrávač se zakládá znovu, a to rovnou v tomto kliknutí –
           jen v gestu prohlížeč zvuk opravdu pustí */
        if (audioFor(state.key)) startAudio(true);
        else renderAudio();
      });
    }
    /* panel na druhé obrazovce: otevření a zavření z menu */
    $('panelOpen').addEventListener('click', openPanel);
    $('panelClose').addEventListener('click', closePanelWindow);
    $('panelBlank').addEventListener('click', stopPanelBroadcast);
    if ($('panelReconnect')) $('panelReconnect').addEventListener('click', reconnectPanel);
    $('panelReset').addEventListener('click', resetToSingle);
    if ($('currentChange')) $('currentChange').addEventListener('click', showModeStep);

    /* stav v menu se hned přepne, když síť vypadne nebo se vrátí */
    window.addEventListener('online', renderAppStatus);
    window.addEventListener('offline', renderAppStatus);
    /* po rozbalení se stav ukáže hned, ne až za vteřinu */
    $('pickerMore').addEventListener('toggle', () => {
      renderAppStatus();
      /* nastavení se po rozbalení posune na začátek – je hned vidět a jde se od něj
         kolečkem vrátit nahoru na volbu režimu i stanice */
      if (!$('pickerMore').open) return;
      const body = $('stationPicker').querySelector('.picker-body');
      if (!body) return;
      const shift = $('pickerMore').getBoundingClientRect().top - body.getBoundingClientRect().top;
      body.scrollTop = Math.max(0, body.scrollTop + shift - 8);
    });

    /* kolečko myši nad hlavičkou, patou nebo okolím karty posouvá menu taky –
       jinak to vypadá, že se v nastavení nedá dostat nahoru */
    $('stationPicker').addEventListener('wheel', (e) => {
      const body = $('stationPicker').querySelector('.picker-body');
      if (!body || !pickerOpen()) return;
      if (e.target.closest && e.target.closest('.picker-body')) return;
      if (body.scrollHeight <= body.clientHeight + 1) return;
      body.scrollTop += e.deltaY;
      e.preventDefault();
    }, { passive: false });

    $('modeStep').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      setMode(btn.dataset.mode);
      showStationStep();
    });

    document.addEventListener('keydown', (e) => {
      if (state.demo) return; /* demo režim: žádné klávesové zkratky */
      if (e.defaultPrevented) return; /* klávesu už zpracovalo pole pro hledání */
      /* Esc zavře hlavní menu v obou krocích, i když je fokus na tlačítku */
      if (e.key === 'Escape' && $('stationPicker').classList.contains('open')) {
        e.preventDefault();
        closePicker();
        return;
      }
      /* čísla 1–9 vyberou stejně očíslovanou dlaždici oblíbené stanice */
      if ($('stationPicker').classList.contains('open') && /^[1-9]$/.test(e.key) &&
          !e.ctrlKey && !e.metaKey && !e.altKey && document.activeElement !== $('stationSearch')) {
        const tile = document.querySelectorAll('#favTiles button[data-tile-key]')[Number(e.key) - 1];
        if (tile) {
          e.preventDefault();
          chooseStation(tile.dataset.tileKey, tile.dataset.tileName);
          return;
        }
      }
      /* v otevřeném nastavení šipky posouvají obsah, ne výběr režimu */
      const inSettings = !!(document.activeElement && document.activeElement.closest &&
        document.activeElement.closest('#pickerMore'));
      /* při psaní do hledání šipky patří nabídce, ne volbě režimu */
      const inSearch = document.activeElement === $('stationSearch');
      /* šipky nahoru/dolů vybírají režim, Enter potvrdí */
      if ($('stationPicker').classList.contains('open') && currentMenuStep() === 'mode' && !inSettings && !inSearch) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          selectMode((e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1);
          return;
        }
        if (e.key === 'Enter' && !(e.target && e.target.closest && e.target.closest('.mode-btn'))) {
          const btn = selectedModeButton();
          if (btn) { e.preventDefault(); btn.click(); }
          return;
        }
      }
      if (/input|textarea|select/i.test(document.activeElement.tagName)) return;
      /* jedna klávesa přepne odjezdy a příjezdy */
      if (!isMenuMode() && !pickerOpen() && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        switchMode();
        return;
      }
      /* R obnoví stránku, když je na serveru novější verze */
      if ((e.key === 'r' || e.key === 'R') && state.update) {
        e.preventDefault();
        reloadForUpdate();
        return;
      }
      /* hlasitost jde měnit i na otevřené tabuli – jen klávesami +/− o 5 %;
         jezdce má jen menu, tady se hodnota na chvíli ukáže v patičce */
      if (!pickerOpen() && !isMenuMode()) {
        if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) {
          if (!audioFor(state.key) || !audioAllowed()) return;
          e.preventDefault();
          setVolume(state.volume + (e.key === '+' || e.key === '=' ? 5 : -5));
          flashVolume();
          return;
        }
      }
      if (e.key === 's' || e.key === 'S') openPicker();
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) document.exitFullscreen();
        else requestFullscreen();
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(renderRows, 150);
    });

    /* kiosk: pohyb myši, dotyk nebo klávesa kurzor zase ukáže */
    ['mousemove', 'mousedown', 'touchstart', 'keydown'].forEach((evt) => {
      document.addEventListener(evt, hideCursorSoon, { passive: true });
    });

    /* skrytá karta nic nestahuje; po návratu na tabuli se data načtou hned
       a znovu si řekneme, ať obrazovka nesví */
    document.addEventListener('visibilitychange', () => {
      state.hidden = document.visibilityState === 'hidden';
      if (document.visibilityState !== 'visible') return;
      keepAwake();
      if (state.key && !isMenuMode()) {
        if (state.pollTimer) clearTimeout(state.pollTimer);
        state.pollTimer = null;
        loadBoard();
      }
    });
  }

  /* ---------------- kiosk: obrazovka nesmí spát, kurzor zmizí ---------------- */
  async function keepAwake() {
    if (!('wakeLock' in navigator)) return;
    if (state.wakeLock && !state.wakeLock.released) return;
    try {
      state.wakeLock = await navigator.wakeLock.request('screen');
      state.wakeLock.addEventListener('release', () => { state.wakeLock = null; });
    } catch (e) { /* zařízení nebo prohlížeč probuzení nepovolil */ }
  }

  function hideCursorSoon() {
    document.body.classList.remove('cursor-hidden');
    if (state.cursorTimer) clearTimeout(state.cursorTimer);
    state.cursorTimer = setTimeout(() => {
      const picker = $('stationPicker');
      /* ve výběru stanice kurzor zůstává – tam se kliká */
      if (picker && picker.classList.contains('open')) { hideCursorSoon(); return; }
      document.body.classList.add('cursor-hidden');
    }, CURSOR_IDLE_MS);
  }

  /* ---------------- adresa tabule: ?key=3444&mode=arr&kiosk=1 ---------------- */
  function readParams() {
    const params = new URLSearchParams(location.search);
    const key = (params.get('key') || '').trim();
    const mode = (params.get('mode') || '').trim().toLowerCase();
    if (/^\d+$/.test(key)) {
      state.key = key;
      state.name = '';
      state.urlKey = key;
    }
    if (mode === 'arr' || mode === 'dep') state.mode = mode;
    state.kiosk = /^(1|true|yes)$/i.test((params.get('kiosk') || '').trim());
    state.demo = /^(1|true|yes)$/i.test((params.get('demo') || '').trim());
    if (state.demo) { state.kiosk = true; document.body.classList.add('is-demo'); }
    if (state.kiosk) document.body.classList.add('is-kiosk');
    state.panel = /^(1|true|yes)$/i.test((params.get('panel') || '').trim());
    if (state.panel) {
      document.body.classList.add('is-panel');
    } else {
      /* okno, které jednou otevřelo panel, zůstává menu i po obnovení stránky */
      try { state.menu = sessionStorage.getItem(MENU_KEY) === '1'; } catch (e) { state.menu = false; }
      /* panel právě běží (i v jiném okně) – tohle okno je menu od první vteřiny */
      if (!state.menu && panelMarkFresh()) state.menu = true;
      if (state.menu) document.body.classList.add('is-menu');
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline režim není dostupný */ });
  }

  /* ---------------- start ---------------- */
  function init() {
    tickClock();
    tickBlinkPhase();
    setInterval(tickClock, 1000);
    setInterval(tickBlinkPhase, 120);
    setInterval(renderAppStatus, 1000);
    bindUI();
    readFlip();
    state.volume = readVolume();
    if (state.demo) state.volume = 0;
    readSettings();
    renderSettings();
    state.hidden = document.visibilityState === 'hidden';

    readParams();
    setMode(state.mode);
    /* odkazy na vysílání jsou v audio.json – až po jejich načtení má smysl spouštět zvuk */
    loadAudioConfig();
    /* YouTube IFrame API načteme předem, aby byl přehrávač připravený v rámci
       prvního uživatelského gesta (mobile autoplay se zvukem) */
    loadYouTubeApi().catch(() => { /* ignorujeme – načte se znovu při startAudio */ });
    setInterval(audioWatchdog, AUDIO_WATCH_MS);
    setInterval(reloadIfStale, 30000);
    setInterval(applyDim, 30000);
    /* jestli na serveru neběží novější build – kiosk tak nezůstane na staré verzi */
    checkVersion();
    setInterval(checkVersion, VERSION_CHECK_MS);

    if (state.panel) {
      /* panel nemá menu ani seznam stanic – jen tabuli a černou, když není co zobrazit */
      initPanel();
      updateBlank();
      if (state.key) {
        setStatus('', 'Načítám data ze Správy železnic…');
        startPolling();
        scheduleRotation();
      }
      keepAwake();
      hideCursorSoon();
      registerServiceWorker();
      return;
    }

    initChannel();
    setInterval(checkPanelAlive, 2000);
    /* menu se hlásí panelu: podle toho panel pozná, že má běžet, a po zavření menu zčerná */
    sendToPanel({ type: 'menu-hello' });
    setInterval(() => sendToPanel({ type: 'menu-alive' }), PANEL_PING_MS);
    window.addEventListener('pagehide', () => sendToPanel({ type: 'menu-bye' }));

    /* okno menu: tabule se v něm nikdy nezobrazuje, jen se v něm vybírá */
    if (isMenuMode()) {
      loadStations();
      keepAwake();
      hideCursorSoon();
      registerServiceWorker();
      openPicker();
      renderPanelSetup();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || !isMenuMode()) return;
        sendToPanel({ type: 'menu-hello' });
        setTimeout(answerPanel, 250);
      });
      return;
    }

    if (state.key) {
      setStatus('', 'Načítám data ze Správy železnic…');
      startPolling();
      scheduleRotation();
    }

    loadStations();
    keepAwake();
    hideCursorSoon();
    /* logo otevírá menu – openPicker je globální pro inline onclick */
    window.openPicker = openPicker;
    const logo = document.querySelector('.k-icon');
    if (logo) {
      /* na mobilech se spoleháme na click (touch se převede na click);
         pointerdown navíc pokryje případ, kdy prohlížeč click nepošle */
      const handleOpen = (e) => {
        if (state.demo) return; /* demo: menu se neotvírá, kiosk ho má kvůli obsluze na PC */ /* kiosk/demo: menu se neotevírá */
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (!pickerOpen()) openPicker();
      };
      logo.addEventListener('click', handleOpen);
      logo.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') handleOpen(e);
      });
    }
    registerServiceWorker();
    /* bez zvolené stanice se nic nenačítá – tabule to musí říct, ne hlásit načítání */
    if (!state.key) {
      renderRows();
      setStatus('', 'Vyberte stanici – menu otevřete klávesou S.');
    }
    /* v kiosku s přednastavenou stanicí se výběr při startu neotevírá */
    if (!state.key || !state.kiosk) openPicker();
  }

  /* ---------- Limit 3 otevřených tabulí (lease) ---------- */
  const LEASE_KEY = 'cdTabule.leaseId.v1';
  const LEASE_ORIGIN_KEY = 'cdTabule.leaseOrigin.v1';
  const LEASE_LIMIT = 3;
  let leaseTimer = null;
  let leaseBadge = null;

  function leaseTimeOrigin() { return String(performance.timeOrigin); }

  function ensureLeaseBadge() {
    if (leaseBadge) return leaseBadge;
    leaseBadge = document.createElement('div');
    leaseBadge.id = 'leaseBadge';
    leaseBadge.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:9998;background:rgba(10,39,66,.85);color:#fff;padding:6px 10px;border-radius:999px;font:600 13px/1 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3);display:none;';
    document.body.appendChild(leaseBadge);
    return leaseBadge;
  }

  function updateLeaseBadge(active, limit) {
    const b = ensureLeaseBadge();
    b.textContent = (active || 0) + ' / ' + (limit || LEASE_LIMIT);
    b.style.display = '';
  }

  function showLeaseModal(data) {
    let modal = document.getElementById('leaseModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'leaseModal';
      modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;';
      document.body.appendChild(modal);
    }
    const leases = (data && Array.isArray(data.leases)) ? data.leases : [];
    modal.innerHTML = '';
    const card = document.createElement('div');
    card.style.cssText = 'background:#fff;max-width:480px;width:100%;border-radius:12px;padding:20px;box-shadow:0 8px 32px rgba(0,0,0,.3);font-family:system-ui,sans-serif;';
    card.innerHTML = '<h2 style="margin:0 0 8px;font-size:18px">Dosažen limit 3 otevřených tabulí</h2>' +
      '<p style="margin:0 0 12px;color:#444;font-size:14px">Zavřete jednu z aktivních tabulí, nebo ji uvolněte zde, a zkuste to znovu.</p>';
    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:8px;margin-bottom:12px;';
    leases.forEach((l) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid #ddd;border-radius:8px;font-size:13px;';
      const info = document.createElement('span');
      info.textContent = (l.ua || 'Tabule') + ' · ' + new Date(l.lastSeen || l.createdAt).toLocaleTimeString('cs-CZ');
      const btn = document.createElement('button');
      btn.textContent = 'Uvolnit';
      btn.style.cssText = 'padding:6px 10px;border:none;border-radius:6px;background:#0a2742;color:#fff;cursor:pointer;';
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        await fetch('/api/board/lease/release', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leaseId: l.id }), credentials: 'same-origin' });
        modal.style.display = 'none';
        await acquireLease();
      });
      row.appendChild(info);
      row.appendChild(btn);
      list.appendChild(row);
    });
    if (!leases.length) {
      const empty = document.createElement('p');
      empty.textContent = 'Seznam aktivních tabulí není dostupný.';
      empty.style.cssText = 'color:#666;font-size:13px;';
      list.appendChild(empty);
    }
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Zavřít';
    closeBtn.style.cssText = 'padding:8px 12px;border:1px solid #ccc;border-radius:8px;background:#fff;cursor:pointer;';
    closeBtn.addEventListener('click', () => { modal.style.display = 'none'; });
    card.appendChild(list);
    card.appendChild(closeBtn);
    modal.appendChild(card);
    modal.style.display = 'flex';
  }

  async function acquireLease() {
    // ochrana proti duplikovanému tabu (Chrome kopíruje sessionStorage)
    const origin = leaseTimeOrigin();
    const storedOrigin = sessionStorage.getItem(LEASE_ORIGIN_KEY);
    if (storedOrigin && storedOrigin !== origin) {
      sessionStorage.removeItem(LEASE_KEY);
    }
    sessionStorage.setItem(LEASE_ORIGIN_KEY, origin);

    let leaseId = sessionStorage.getItem(LEASE_KEY);
    if (leaseId) {
      try {
        const hb = await fetch('/api/board/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leaseId }), credentials: 'same-origin' });
        if (hb.ok) {
          const d = await hb.json();
          updateLeaseBadge(d.active, d.limit);
          startLeaseHeartbeat();
          return true;
        }
        if (hb.status === 410) sessionStorage.removeItem(LEASE_KEY);
      } catch (e) { /* ignore */ }
    }
    leaseId = sessionStorage.getItem(LEASE_KEY);
    try {
      const res = await fetch('/api/board/lease', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' });
      if (res.ok) {
        const d = await res.json();
        sessionStorage.setItem(LEASE_KEY, d.leaseId);
        updateLeaseBadge(d.active, d.limit);
        startLeaseHeartbeat();
        return true;
      }
      if (res.status === 409) {
        const d = await res.json();
        showLeaseModal(d);
        try { const s = await fetch('/api/board/status', { credentials: 'same-origin' }); if (s.ok) { const sd = await s.json(); updateLeaseBadge(sd.active, sd.limit); } } catch (e) {}
        return false;
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function startLeaseHeartbeat() {
    if (leaseTimer) clearInterval(leaseTimer);
    leaseTimer = setInterval(async () => {
      const id = sessionStorage.getItem(LEASE_KEY);
      if (!id) return;
      try {
        const res = await fetch('/api/board/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leaseId: id }), credentials: 'same-origin' });
        if (res.ok) {
          const d = await res.json();
          updateLeaseBadge(d.active, d.limit);
        } else if (res.status === 410) {
          sessionStorage.removeItem(LEASE_KEY);
          await acquireLease();
        }
      } catch (e) { /* ignore */ }
    }, 25000);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const id = sessionStorage.getItem(LEASE_KEY);
    if (!id) return;
    fetch('/api/board/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ leaseId: id }), credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) updateLeaseBadge(d.active, d.limit); })
      .catch(() => {});
  });

  window.addEventListener('pagehide', () => {
    const id = sessionStorage.getItem(LEASE_KEY);
    if (id) {
      try { navigator.sendBeacon('/api/board/lease/release', new Blob([JSON.stringify({ leaseId: id })], { type: 'application/json' })); } catch (e) {}
    }
  });

  // spustit lease až po načtení stránky (jen pokud je přihlášen)
  setTimeout(() => { acquireLease().catch(() => {}); }, 1000);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
