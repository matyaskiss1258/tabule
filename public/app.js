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
  /* verze buildu – bere se z odkazu na app.js (?v=6), takže se nemůže rozejít s nasazením */
  const APP_VERSION = (function () {
    const src = document.currentScript && document.currentScript.src;
    const m = src ? /[?&]v=([^&]+)/.exec(src) : null;
    return m ? m[1] : '';
  })();
  /* číslo vydání na GitHubu – musí sedět s tagem release */
  const APP_RELEASE = '1.2.0';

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
    stationTimer: null,
    stations: [],
    large: false, /* velká stanice – ukazuje se až MAX_ROWS_BIG spojů */
    active: 0,
    results: [],
    loading: false,
    kiosk: false,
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
    dataFromCache: false /* poslední odpověď přišla ze service workeru, ne ze sítě */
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

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* časy tabule jsou v českém pásmu, proto i hodiny zobrazujeme v Europe/Prague */
  const TZ = { timeZone: 'Europe/Prague' };
  function hhmm(d) {
    return d.toLocaleTimeString('cs-CZ', { ...TZ, hour: '2-digit', minute: '2-digit', hour12: false });
  }
  function hhmmss(d) {
    return d.toLocaleTimeString('cs-CZ', { ...TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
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
      '<div><b>' + cz + '</b><span>' + en + '</span></div>'
    ).join('');
  }

  function setMode(mode) {
    state.mode = mode === 'arr' ? 'arr' : 'dep';
    const arrival = state.mode === 'arr';
    document.body.classList.toggle('is-arrival', arrival);
    $('boardTitle').innerHTML = arrival ? 'Příjezd <em>/ Arrival</em>' : 'Odjezd <em>/ Departure</em>';
    $('boardSub').textContent = '';
    renderCols();
    document.title = (arrival ? 'Příjezdy' : 'Odjezdy') +
      (state.name ? ' · ' + state.name : '') + ' · Správa železnic';
    state.signature = '';
    /* odjezdová a příjezdová tabule mohou mít každá jiné vysílání */
    if (state.key) syncAudio();
  }

  /* ---------------- hodiny ---------------- */
  function tickClock() {
    /* dvojtečka u hodin bliká ve stejné fázi jako časy na tabuli */
    const t = hhmm(new Date());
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
    }).formatToParts(new Date());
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
    const now = Date.now();
    const cells = document.querySelectorAll('#rows [data-blink]');
    for (let i = 0; i < cells.length; i++) {
      const diff = (Number(cells[i].dataset.blink) - now) / 1000;
      /* bliká se od 3 minut před časem až do zmizení spoje z tabule;
         když přijde zpoždění, cílem je očekávaný čas, takže blikání počká na něj */
      cells[i].classList.toggle('blink', diff <= 180);
    }
  }

  /* všechny blikající časy blikají společně – fáze je daná hodinami, ne okamžikem rozsvícení */
  function tickBlinkPhase() {
    document.documentElement.classList.toggle('blink-off', Date.now() % 1000 >= 500);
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

  /* menu i tabule mají vlastní jezdec – oba musí ukazovat stejnou hodnotu */
  function applyVolumeUI() {
    const fill = state.volume + '%';
    [['optVolume', 'volValue'], ['volSlider', 'volOut']].forEach((pair) => {
      const slider = $(pair[0]);
      if (slider) {
        if (slider.value !== String(state.volume)) slider.value = String(state.volume);
        slider.style.setProperty('--fill', fill);
      }
      const out = $(pair[1]);
      if (out) out.textContent = state.volume + ' %';
    });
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
    /* zvuk patří panelu – menu na PC mlčí, aby hrálo jen jedno zařízení */
    const muted = !audioAllowed();
    /* hlasitost jde nastavit vždy, i u stanice bez vysílání – platí pro každou,
       která stream má; ovládání je jen v „Stav a nastavení“, tabule zůstává čistá */
    const box = $('audioSetup');
    if (!box) return;
    applyVolumeUI();
    /* hlasitost jde ovládat přímo na tabuli jen tam, kde opravdu něco hraje */
    const boardVol = $('boardVolume');
    if (boardVol) boardVol.hidden = !(cfg && audioAllowed() && !state.kiosk);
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
      startAudio();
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
    } else if (code === 101 || code === 150) {
      state.audioError = 'YouTube nedovolil přehrání na této stránce (stream zakázal vkládání).';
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
      if (state.audio && state.audioError && audioFor(state.key)) startAudio();
    };
    document.addEventListener('pointerdown', retry, true);
    document.addEventListener('keydown', retry, true);
  }

  /* plynulé zesílení z 0 na uloženou hlasitost – žádné prásknutí do ticha */
  function fadeIn() {
    if (audioFadeTimer) { clearInterval(audioFadeTimer); audioFadeTimer = null; }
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
  function startAudio() {
    const cfg = audioFor(state.key);
    const frame = $('audioFrame');
    if (!cfg || !frame) return;
    destroyPlayer();
    const hostId = 'ytAudioHost' + (++audioHostSeq);
    frame.innerHTML = '<div id="' + hostId + '"></div>';
    state.audio = true;
    state.audioStream = youtubeId(cfg.stream);
    state.audioPlaying = false;
    state.audioError = '';
    audioStartedAt = Date.now();
    audioProgressAt = 0;
    audioProgressTime = -1;
    renderAudio();
    const key = state.key;
    loadYouTubeApi().then((YT) => {
      if (!state.audio || state.key !== key) return;
      ytPlayer = new YT.Player(hostId, {
        videoId: youtubeId(cfg.stream),
        playerVars: { autoplay: 1, playsinline: 1, rel: 0 },
        events: {
          onReady: (e) => {
            /* začínáme z ticha, zesílí se až když stream opravdu hraje */
            e.target.setVolume(0);
            e.target.playVideo();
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
          onError: (e) => audioFailed(e.data)
        }
      });
    }).catch(() => audioFailed('iframe_api'));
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

  function checkMenuAlive() {
    if (!state.panel || !state.menuSeen || state.menuMissing) return;
    if (Date.now() - state.menuAliveAt > MENU_STALE_MS) setMenuMissing(true);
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
    const badge = $('screenBadge');
    if (badge) {
      badge.textContent = isMenuMode() ? (open ? 'menu + panel' : 'menu') : 'jedna obrazovka';
      badge.className = 'set-chip ' + (open ? 'is-on' : 'is-off');
    }
    status.textContent = open ? 'běží' : (isMenuMode() ? 'zavřený' : 'vypnutý');
    status.className = 'set-chip ' + (open ? 'is-on' : 'is-off');
    if (openBtn) openBtn.hidden = open;
    if (closeBtn) closeBtn.hidden = !open;
    if (blankBtn) blankBtn.hidden = !open;
    if (reconnectBtn) reconnectBtn.hidden = !open;
    if (resetBtn) resetBtn.hidden = !isMenuMode();
    if (msg) {
      msg.textContent = open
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
    setInterval(checkMenuAlive, 5000);
    if (state.key) revealBoard();
  }

  /* zvuk smí hrát jen jedno okno – panel, pokud existuje */
  function audioAllowed() {
    return state.panel || !isMenuMode();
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
      })
      .catch(() => {
        $('pickerHint').textContent = 'Seznam stanic se nepodařilo načíst. Spusťte prosím aplikaci přes server (node server.mjs).';
      });
  }

  function searchStations(query) {
    const q = fold(query);
    if (!q) {
      const preferred = state.name ? [state.name] : [];
      const rest = state.stations.filter((s) => !preferred.includes(s.name)).slice(0, 8);
      return state.stations.filter((s) => preferred.includes(s.name)).concat(rest);
    }
    const starts = [];
    const contains = [];
    state.stations.forEach((s) => {
      const f = fold(s.name);
      if (f.indexOf(q) === 0) starts.push(s);
      else if (f.indexOf(q) !== -1) contains.push(s);
    });
    return starts.concat(contains).slice(0, 9);
  }

  function renderSuggestions() {
    const list = $('stationSuggest');
    const hint = $('pickerHint');
    state.results = searchStations($('stationSearch').value);
    if (!state.results.length) {
      list.innerHTML = '<li class="empty">Stanici jsme nenašli. Zkuste jiný začátek názvu.</li>';
      state.active = -1;
      hint.textContent = state.stations.length ? 'Seznam obsahuje ' + state.stations.length + ' stanic.' : 'Načítám seznam stanic…';
      return;
    }
    if (state.active < 0 || state.active >= state.results.length) state.active = 0;
    list.innerHTML = state.results.map((s, i) =>
      '<li role="presentation"><button type="button" role="option" aria-selected="' + (i === state.active) + '"' +
      ' class="' + (i === state.active ? 'active' : '') + '" data-key="' + esc(s.key) + '" data-name="' + esc(s.name) + '">' +
      '<span>' + esc(s.name) + '</span>' +
      (state.key === s.key ? '<span class="pill">aktuální</span>' : '') +
      '</button></li>'
    ).join('');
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
        : 'aktuální tabule';
    box.innerHTML =
      '<span>' + main + '</span>' +
      '<span><kbd>Enter</kbd> potvrdit</span>' +
      '<span><kbd>Esc</kbd> zavřít</span>' +
      '<span><kbd>S</kbd> menu · <kbd>F</kbd> celá obrazovka</span>';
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

  function showModeStep() {
    $('modeStep').hidden = false;
    $('stationStep').hidden = true;
    if ($('currentStep')) $('currentStep').hidden = true;
    $('modeStep').classList.remove('step-in');
    void $('modeStep').offsetWidth;
    $('modeStep').classList.add('step-in');
    $('pickerTitle').textContent = 'Co chcete zobrazit?';
    $('pickerSubtitle').textContent = 'Vyberte odjezdovou nebo příjezdovou tabuli.';
    /* při návratu z výběru stanice je vidět, který režim je zvolený */
    Array.prototype.forEach.call($('modeStep').querySelectorAll('.mode-btn'), (btn) => {
      btn.classList.toggle('is-selected', btn.dataset.mode === state.mode);
    });
    renderKeyHints('mode');
    const current = $('modeStep').querySelector('.mode-btn[data-mode="' + state.mode + '"]');
    const first = current || $('modeStep').querySelector('.mode-btn');
    if (first) setTimeout(() => first.focus(), 70);
  }

  function showStationStep() {
    $('modeStep').hidden = true;
    $('stationStep').hidden = false;
    if ($('currentStep')) $('currentStep').hidden = true;
    $('stationStep').classList.remove('step-in');
    void $('stationStep').offsetWidth;
    $('stationStep').classList.add('step-in');
    $('pickerTitle').textContent = state.mode === 'arr' ? 'Příjezdová tabule' : 'Odjezdová tabule';
    $('pickerSubtitle').textContent = 'Napište začátek názvu – našeptávač nabídne stanice ze seznamu Správy železnic.';
    $('pickerStepLabel').textContent = state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy';
    renderKeyHints('station');
    const input = $('stationSearch');
    state.active = 0;
    state.results = searchStations(input.value);
    renderSuggestions();
    setTimeout(() => input.focus(), 70);
  }

  function showCurrentStep() {
    if (!$('currentStep')) return;
    $('modeStep').hidden = true;
    $('stationStep').hidden = true;
    $('currentStep').hidden = false;
    const found = state.stations.filter((s) => s.key === state.key)[0];
    if ($('currentBoardName')) $('currentBoardName').textContent = (found && found.name) || state.name || state.key;
    if ($('currentBoardMode')) $('currentBoardMode').textContent = state.mode === 'arr' ? 'příjezdy' : 'odjezdy';
    $('pickerTitle').textContent = 'Aktuálně na panelu';
    $('pickerSubtitle').textContent = 'Změnu režimu nebo stanice provedete tlačítkem níž.';
    renderKeyHints('current');
  }

  function openPicker() {
    /* panel žádné menu nemá – ovládá se z okna na monitoru PC */
    if (state.panel) return;
    const box = $('stationPicker');
    box.classList.add('open');
    box.setAttribute('aria-hidden', 'false');
    const body = box.querySelector('.picker-body');
    if (body) body.scrollTop = 0;
    $('stationSearch').value = '';
    if (isMenuMode() && state.key) showCurrentStep(); else showModeStep();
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
      setMode(state.mode);
      syncAudio();
      renderRows();
      updateBlank();
      revealBoard();
      setStatus('', 'Načítám data ze Správy železnic…');
      startPolling();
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
    const age = state.lastOkAt ? Date.now() - state.lastOkAt : Infinity;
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
    const online = navigator.onLine !== false && !state.dataFromCache;
    let data = 'zatím žádná';
    if (state.loaded && state.lastOkAt) {
      const sec = Math.max(0, Math.round((Date.now() - state.lastOkAt) / 1000));
      data = hhmmss(new Date(state.lastOkAt)) + ' · ' + (sec < 3 ? 'právě teď' : 'před ' + ageText(sec));
    }
    el.innerHTML =
      '<span class="st-item"><b>Verze</b> v' + esc(APP_RELEASE) + '</span>' +
      '<span class="st-item"><b>Poslední data</b> ' + esc(data) + '</span>' +
      '<span class="st-item' + (online ? '' : ' st-off') + '"><i class="st-dot"></i>' +
      (online ? 'Online' : (state.dataFromCache ? 'Offline · data z paměti' : 'Offline')) + '</span>';
  }

  /* ---------------- načítání dat ---------------- */
  function loadBoard() {
    if (!state.key || isMenuMode()) return;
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
        if (data.station && data.station !== state.name) {
          state.name = data.station;
          document.title = (state.mode === 'arr' ? 'Příjezdy' : 'Odjezdy') + ' · ' + data.station;
        }
        const rows = data.rows || [];
        if (!data.error) state.loaded = true;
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
        if (!result.offline && !data.error) state.lastOkAt = Date.now();
        /* běžně patička nic nehlásí – jen když data vypadnou nebo jsme offline */
        if (result.offline) {
          setOutageStatus('Offline – poslední načtená data · ' + hhmmss(new Date()));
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
        state.pollTimer = setTimeout(loadBoard, POLL_MS);
      });
  }

  function startPolling() {
    if (state.pollTimer) clearTimeout(state.pollTimer);
    state.lastOkAt = Date.now();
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
      const blinkAttr = blinkMs == null ? '' : ' data-blink="' + (Date.now() + blinkMs) + '"';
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
    const age = state.lastOkAt ? Date.now() - state.lastOkAt : Infinity;
    let html;
    if (!state.key) {
      html = '<b>Vyberte stanici pro zobrazení tabule.</b>';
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
    input.addEventListener('input', () => { state.active = 0; renderSuggestions(); });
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
      const btn = e.target.closest('button[data-key]');
      if (btn) chooseStation(btn.dataset.key, btn.dataset.name);
    });
    $('pickerConfirm').addEventListener('click', confirmPick);
    $('pickerSkip').addEventListener('click', closePicker);
    /* z výběru stanice zpátky na volbu odjezdů/příjezdů */
    $('pickerBack').addEventListener('click', showModeStep);
    /* nastavení v menu: vypínač animace posunu (ovládá se Tabem a mezerníkem) */
    $('optFlip').addEventListener('change', (e) => setFlip(e.target.checked));
    /* hlasitost jde z menu i přímo z tabule a mění se za chodu */
    $('optVolume').addEventListener('input', (e) => setVolume(e.target.value));
    $('volSlider').addEventListener('input', (e) => setVolume(e.target.value));
    $('volDown').addEventListener('click', () => setVolume(state.volume - 5));
    $('volUp').addEventListener('click', () => setVolume(state.volume + 5));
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
    $('pickerMore').addEventListener('toggle', renderAppStatus);

    $('modeStep').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn) return;
      setMode(btn.dataset.mode);
      showStationStep();
    });

    document.addEventListener('keydown', (e) => {
      /* Esc zavře hlavní menu v obou krocích, i když je fokus na tlačítku */
      if (e.key === 'Escape' && $('stationPicker').classList.contains('open')) {
        e.preventDefault();
        closePicker();
        return;
      }
      /* první krok menu: šipky nahoru/dolů vybírají režim, Enter potvrdí */
      if ($('stationPicker').classList.contains('open') && !$('modeStep').hidden) {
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
      /* hlasitost jde měnit i na otevřené tabuli – V skočí na jezdec, +/− o 5 % */
      if (!pickerOpen() && !isMenuMode()) {
        if (e.key === 'v' || e.key === 'V') {
          const box = $('boardVolume');
          const slider = $('volSlider');
          if (box && !box.hidden && slider) { e.preventDefault(); slider.focus(); }
          return;
        }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) {
          if (!$('boardVolume') || $('boardVolume').hidden) return;
          e.preventDefault();
          setVolume(state.volume + (e.key === '+' || e.key === '=' ? 5 : -5));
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

    /* po přepnutí okna zpátky na tabuli si znovu řekneme, ať obrazovka nesví */
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') keepAwake();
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
    }
    if (mode === 'arr' || mode === 'dep') state.mode = mode;
    state.kiosk = /^(1|true|yes)$/i.test((params.get('kiosk') || '').trim());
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

    readParams();
    setMode(state.mode);
    /* odkazy na vysílání jsou v audio.json – až po jejich načtení má smysl spouštět zvuk */
    loadAudioConfig();
    setInterval(audioWatchdog, AUDIO_WATCH_MS);
    setInterval(reloadIfStale, 30000);

    if (state.panel) {
      /* panel nemá menu ani seznam stanic – jen tabuli a černou, když není co zobrazit */
      initPanel();
      updateBlank();
      if (state.key) {
        setStatus('', 'Načítám data ze Správy železnic…');
        startPolling();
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
    }

    loadStations();
    keepAwake();
    hideCursorSoon();
    registerServiceWorker();
    /* v kiosku s přednastavenou stanicí se výběr při startu neotevírá */
    if (!state.key || !state.kiosk) openPicker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
