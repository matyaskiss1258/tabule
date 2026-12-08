// ---------- Navigation ----------
function closeNav() {
  const nav = document.getElementById('navLinks');
  const toggle = document.querySelector('.nav-toggle');
  const scrim = document.getElementById('navScrim');
  if (!nav) return;
  nav.classList.remove('open');
  if (scrim) scrim.classList.remove('open');
  document.body.classList.remove('nav-open');
  if (toggle) {
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Menu');
    toggle.textContent = '☰';
  }
}

function toggleNav() {
  const nav = document.getElementById('navLinks');
  const toggle = document.querySelector('.nav-toggle');
  const scrim = document.getElementById('navScrim');
  if (!nav) return;
  const open = nav.classList.toggle('open');
  if (scrim) scrim.classList.toggle('open', open);
  document.body.classList.toggle('nav-open', open);
  if (toggle) {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Zavřít menu' : 'Menu');
    toggle.textContent = open ? '✕' : '☰';
  }
}

document.querySelectorAll('.nav-links a, .nav-links button').forEach(link => {
  link.addEventListener('click', closeNav);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeNav();
});

document.addEventListener('click', (event) => {
  const nav = document.getElementById('navLinks');
  const toggle = document.querySelector('.nav-toggle');
  if (!nav || !nav.classList.contains('open')) return;
  if (nav.contains(event.target) || (toggle && toggle.contains(event.target))) return;
  closeNav();
});

// ---------- Header scroll effect ----------
const header = document.getElementById('header');
window.addEventListener('scroll', () => {
  if (window.scrollY > 50) {
    header.classList.add('scrolled');
  } else {
    header.classList.remove('scrolled');
  }
});

// ---------- Náhled tabule na úzkém displeji ----------
// Tabule má širokou hlavičku (název + hodiny). V náhledu užším než 420 px se
// začala překrývat, proto ji vykreslíme v logické šířce 420 px a plynule
// zmenšíme. Samotná tabule se tím nemění.
const BOARD_LOGICAL = 420;
let boardFitWidth = -1;

function fitBoardFrame() {
  const viewport = document.getElementById('boardViewport');
  const frame = document.getElementById('boardFrame');
  if (!viewport || !frame) return;

  const width = Math.round(viewport.getBoundingClientRect().width);
  if (!width || width === boardFitWidth) return;
  boardFitWidth = width;

  if (width >= BOARD_LOGICAL) {
    frame.style.width = '';
    frame.style.height = '';
    frame.style.transform = '';
    viewport.style.height = '';
    return;
  }

  const scale = width / BOARD_LOGICAL;
  frame.style.width = BOARD_LOGICAL + 'px';
  frame.style.height = BOARD_LOGICAL + 'px';
  frame.style.transform = 'scale(' + scale + ')';
  viewport.style.height = Math.round(BOARD_LOGICAL * scale) + 'px';
}

window.addEventListener('resize', fitBoardFrame);
window.addEventListener('orientationchange', fitBoardFrame);
fitBoardFrame();

// ---------- Scroll Reveal (IntersectionObserver) ----------
const revealElements = document.querySelectorAll('.reveal, .reveal-left, .reveal-right, .reveal-scale');
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      revealObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.15, rootMargin: '0px 0px -50px 0px' });

revealElements.forEach(el => revealObserver.observe(el));

const staggerGroups = document.querySelectorAll('.stagger');
const staggerObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add('visible');
      staggerObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.1 });

staggerGroups.forEach(el => staggerObserver.observe(el));

// ---------- Animated Counters ----------
function animateCounter(el) {
  const target = parseInt(el.getAttribute('data-target'), 10);
  const duration = 2000;
  const start = performance.now();
  const update = (now) => {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = Math.round(eased * target);
    el.textContent = current.toLocaleString('cs-CZ');
    if (progress < 1) requestAnimationFrame(update);
  };
  requestAnimationFrame(update);
}

const counterObserver = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      animateCounter(entry.target);
      counterObserver.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });

document.querySelectorAll('.stat .number[data-target]').forEach(el => counterObserver.observe(el));

// ---------- FAQ Accordion ----------
function toggleFaq(btn) {
  const item = btn.closest('.faq-item');
  const isOpen = item.classList.contains('open');
  document.querySelectorAll('.faq-item.open').forEach(el => {
    el.classList.remove('open');
    const q = el.querySelector('.faq-question');
    if (q) q.setAttribute('aria-expanded', 'false');
  });
  if (!isOpen) item.classList.add('open');
  btn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
}

document.querySelectorAll('.faq-question').forEach(btn => {
  btn.setAttribute('aria-expanded', 'false');
});

// ---------- Form submission helper (backend API) ----------
function emailErrorText(code) {
  if (code === 'recipient_not_allowed') return 'příjemce není v testovacím režimu Resendu povolen (ověřte doménu nebo použijte e-mail účtu).';
  if (code === 'domain_not_verified') return 'odesílací doména není v Resendu ověřená.';
  if (code === 'quota_exceeded') return 'byl překročen limit odesílání.';
  if (code === 'rate_limit') return 'příliš mnoho požadavků, zkuste to později.';
  if (code === 'attachment_rejected') return 'příloha byla odmítnuta.';
  if (code === 'not_configured') return 'e-mailová služba není nastavena.';
  if (code === 'network_error') return 'chyba sítě při odesílání.';
  if (code === 'smtp_auth_failed') return 'SMTP přihlášení selhalo (zkontrolujte heslo aplikace).';
  if (code === 'recipient_rejected') return 'příjemce byl odmítnut (zkontrolujte adresu).';
  return 'e-mail se nepodařilo odeslat.';
}

async function submitForm(endpoint, data, statusEl, successMsg) {
  statusEl.style.display = 'block';
  statusEl.style.color = 'var(--text-muted)';
  statusEl.textContent = 'Odesílám...';

  try {
    const csrfToken = await getCsrfToken();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify(data)
    });

    const result = await response.json();

    if (response.ok) {
      if (result.emailSent === false) {
        statusEl.style.color = '#b45309';
        statusEl.textContent = successMsg + ' (Upozornění: ' + emailErrorText(result.emailErrorCode) + ')';
      } else {
        statusEl.style.color = '#28a745';
        statusEl.textContent = successMsg;
      }
      return true;
    } else {
      statusEl.style.color = '#dc3545';
      statusEl.textContent = result.error || 'Chyba při odesílání. Zkuste to znovu.';
      return false;
    }
  } catch (err) {
    statusEl.style.color = '#dc3545';
    statusEl.textContent = 'Chyba sítě. Zkuste to znovu nebo napište na matyas.kiss@outlook.cz';
    return false;
  }
}

// ---------- Pricing / school inquiry ----------
// Odkazy na školní formulář jsou běžné kotvy (#schoolFormWrap); registrace žije v přihlašovacím okně.
// Školní formulář je skrytý, takže ho před skokem na kotvu jen odhalíme – scroll řeší prohlížeč.
function revealSchoolForm() {
  const wrap = document.getElementById('schoolFormWrap');
  if (wrap) wrap.hidden = false;
}

async function handleSchoolInquiry(e) {
  e.preventDefault();
  const form = e.target;
  const status = document.getElementById('schoolStatus');
  const value = (field) => form[field].value.trim();
  const optional = (field) => value(field) || 'neuvedeno';
  const message = [
    'Poptávka: Škola – více tabulí (po domluvě)',
    'Název školy: ' + value('schoolName'),
    'IČO: ' + optional('schoolIco'),
    'Kontaktní osoba: ' + value('schoolContact'),
    'Telefon: ' + optional('schoolPhone'),
    'Počet tabulí: ' + value('schoolBoards'),
    '',
    'Poznámka: ' + optional('schoolMessage')
  ].join('\n');

  // Jméno posíláme jen jako kontaktní osobu – server ho omezuje na 100 znaků.
  const success = await submitForm('/api/contact', {
    name: value('schoolContact'),
    email: value('schoolEmail'),
    message
  }, status, 'Poptávka odeslána! Ozveme se vám s nabídkou pro školu.');

  if (success) form.reset();
}

// ---------- Contact Form ----------
function handleSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const status = document.getElementById('formStatus');
  const data = {
    name: form.name.value,
    email: form.email.value,
    message: form.message.value
  };
  submitForm('/api/contact', data, status, 'Zpráva odeslána! Odpovím co nejdříve.');
}

// ---------- Smooth scroll offset for fixed header ----------
document.querySelectorAll('a[href^="#"]').forEach(anchor => {
  anchor.addEventListener('click', function(e) {
    const href = this.getAttribute('href') || '';
    if (href.length < 2) return; // samotné „#“ není kotva
    let target = null;
    try { target = document.querySelector(href); } catch { return; }
    if (!target) return;
    e.preventDefault();
    const top = target.getBoundingClientRect().top + window.pageYOffset - 88;
    window.scrollTo({ top, behavior: 'smooth' });
  });
});

// ---------- Active nav highlight ----------
const sections = document.querySelectorAll('section[id]');
const navLinks = document.querySelectorAll('.nav-links a[href^="#"]');

function updateActiveNav() {
  const offset = 120;
  let current = '';
  sections.forEach(section => {
    if (section.getBoundingClientRect().top <= offset) current = section.id;
  });
  navLinks.forEach(link => {
    link.classList.toggle('active', !!current && link.getAttribute('href') === '#' + current);
  });
}

function onScroll() {
  updateActiveNav();
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const progress = docHeight > 0 ? (scrollTop / docHeight) * 100 : 0;
  const bar = document.getElementById('scrollProgress');
  if (bar) bar.style.width = progress + '%';

  const btn = document.getElementById('backToTop');
  if (btn) {
    if (scrollTop > 400) {
      btn.style.opacity = '1';
      btn.style.pointerEvents = 'auto';
      btn.style.transform = 'translateY(0)';
    } else {
      btn.style.opacity = '0';
      btn.style.pointerEvents = 'none';
      btn.style.transform = 'translateY(10px)';
    }
  }
}

window.addEventListener('scroll', onScroll, { passive: true });
window.addEventListener('load', () => { updateActiveNav(); onScroll(); });
updateActiveNav();
onScroll();

// ---------- Newsletter ----------
async function handleNewsletter(e) {
  e.preventDefault();
  const form = e.target;
  const email = form.querySelector('input[type="email"]').value;
  const status = document.getElementById('newsletterStatus');
  status.style.display = 'block';
  status.style.color = 'var(--text-muted)';
  status.textContent = 'Přihlašuji...';
  try {
    const csrfToken = await getCsrfToken();
    const res = await fetch('/api/newsletter/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify({ email })
    });
    const result = await res.json().catch(() => ({}));
    if (res.ok) {
      if (result.emailSent === false) {
        status.style.color = '#b45309';
        status.textContent = '✓ Přihlášeno k odběru novinek! (Upozornění: ' + emailErrorText(result.emailErrorCode) + ')';
      } else {
        status.style.color = '#28a745';
        status.textContent = '✓ Přihlášeno k odběru novinek!';
      }
      form.reset();
    } else {
      status.style.color = '#dc3545';
      status.textContent = 'Chyba při přihlašování.';
    }
  } catch {
    status.style.color = '#dc3545';
    status.textContent = 'Chyba sítě.';
  }
}

// ---------- Particle Background ----------
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
(function() {
  if (prefersReducedMotion) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'particleCanvas';
  canvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:0;opacity:0.4;';
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let particles = [];
  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resize();
  window.addEventListener('resize', resize);
  for (let i = 0; i < 60; i++) {
    particles.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      vx: (Math.random() - 0.5) * 0.5,
      vy: (Math.random() - 0.5) * 0.5,
      r: Math.random() * 2 + 1,
      alpha: Math.random() * 0.5 + 0.1
    });
  }
  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
      if (p.y < 0 || p.y > canvas.height) p.vy *= -1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0, 51, 102, ${p.alpha})`;
      ctx.fill();
    });
    // Draw connections
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 120) {
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.strokeStyle = `rgba(0, 51, 102, ${0.1 * (1 - dist / 120)})`;
          ctx.stroke();
        }
      }
    }
    requestAnimationFrame(animate);
  }
  animate();
})();

// ---------- Auth Modal ----------
function openAuthModal(tab) {
  const modal = document.getElementById('authModal');
  if (!modal) return;
  modal.classList.add('active');
  document.body.style.overflow = 'hidden';
  if (tab) switchAuthTab(tab);
  const savedEmail = localStorage.getItem('tabule.login.email');
  const emailInput = document.getElementById('loginEmail');
  if (savedEmail && emailInput && !emailInput.value) emailInput.value = savedEmail;
  const remember = document.getElementById('rememberMe');
  if (remember) remember.checked = !!savedEmail;
  checkAccessStatus();
  const firstField = modal.querySelector('.auth-form.active input:not([type="checkbox"]), .auth-form.active select');
  if (firstField) setTimeout(() => firstField.focus({ preventScroll: true }), 250);
}

function closeAuthModal() {
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.classList.remove('active');
    document.body.style.overflow = '';
  }
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAuthModal();
});

function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach(t => {
    const active = t.dataset.tab === tab;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.auth-form').forEach(f => {
    f.classList.toggle('active', f.id === tab + 'Form');
  });
  const status = document.getElementById('authStatus');
  if (status) { status.style.display = 'none'; status.className = 'auth-status'; }
  clearAuthFieldMarks();
}

function togglePw(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  if (btn) {
    const label = show ? 'Skrýt heslo' : 'Zobrazit heslo';
    btn.classList.toggle('is-visible', show);
    btn.setAttribute('aria-label', label);
    btn.setAttribute('title', label);
    btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  }
}

function clearAuthFieldMarks() {
  document.querySelectorAll('.auth-field.invalid').forEach(w => w.classList.remove('invalid'));
}

function markAuthField(id) {
  const input = document.getElementById(id);
  const wrap = input && input.closest('.auth-field');
  if (wrap) wrap.classList.add('invalid');
}

function checkPasswordMatch() {
  const pw = document.getElementById('regPassword');
  const confirm = document.getElementById('regPasswordConfirm');
  if (!pw || !confirm) return;
  const wrap = confirm.closest('.auth-field');
  if (wrap) wrap.classList.toggle('invalid', confirm.value.length > 0 && confirm.value !== pw.value);
}

function checkPasswordStrength(pw) {
  const container = document.getElementById('pwStrength');
  const fill = document.getElementById('strengthFill');
  const text = document.getElementById('strengthText');
  if (!container || !fill || !text) return;
  if (!pw) { container.style.display = 'none'; return; }
  container.style.display = 'block';
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const levels = [
    { w: '25%', c: '#dc3545', t: 'Slabé' },
    { w: '50%', c: '#ffc107', t: 'Střední' },
    { w: '75%', c: '#17a2b8', t: 'Dobré' },
    { w: '100%', c: '#28a745', t: 'Silné' }
  ];
  const lvl = levels[Math.max(0, score - 1)] || levels[0];
  fill.style.width = lvl.w;
  fill.style.background = lvl.c;
  text.textContent = lvl.t;
  text.style.color = lvl.c;
}

function showAuthStatus(msg, type) {
  const el = document.getElementById('authStatus');
  if (!el) return;
  el.textContent = msg;
  el.className = 'auth-status ' + type;
  el.style.display = 'block';
}

const AUTH_FIELDS = ['loginEmail','loginPassword','loginBtn','regFirstName','regLastName','regEmail','regPassword','regPasswordConfirm','regRole','regSource','regMessage','registerBtn'];
function setAuthDisabled(disabled) {
  AUTH_FIELDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = disabled;
  });
}

async function checkAccessStatus() {
  try {
    const res = await fetch('/api/access-status', { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    const blocked = !!data.blocked;
    setAuthDisabled(blocked);
    if (!blocked) return;
    const until = data.until
      ? new Date(data.until).toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
      : '';
    showAuthStatus((data.message ? data.message + ' · ' : '')
      + 'Přihlášení z této IP je pozastaveno' + (until ? ' do ' + until : '') + '.', 'error');
  } catch { /* status je jen doplňková informace */ }
}

checkAccessStatus();

async function getCsrfToken() {
  try {
    const res = await fetch('/api/csrf-token', { credentials: 'include' });
    const data = await res.json();
    return data.csrfToken;
  } catch { return null; }
}

function setBtnLoading(btn, loading) {
  if (!btn) return;
  const text = btn.querySelector('.btn-text');
  const loader = btn.querySelector('.btn-loader');
  if (text) text.style.display = loading ? 'none' : 'inline';
  if (loader) loader.style.display = loading ? 'inline' : 'none';
  btn.disabled = loading;
}

async function handleLogin(e) {
  e.preventDefault();
  setAuthDisabled(false);
  clearAuthFieldMarks();

  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const remember = document.getElementById('rememberMe');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    markAuthField('loginEmail');
    showAuthStatus('Zadejte platný email.', 'error');
    document.getElementById('loginEmail').focus({ preventScroll: true });
    return;
  }
  if (!password) {
    markAuthField('loginPassword');
    showAuthStatus('Zadejte heslo.', 'error');
    document.getElementById('loginPassword').focus({ preventScroll: true });
    return;
  }

  const btn = document.getElementById('loginBtn');
  setBtnLoading(btn, true);
  const csrfToken = await getCsrfToken();

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (res.ok) {
      if (remember && remember.checked) localStorage.setItem('tabule.login.email', email);
      else localStorage.removeItem('tabule.login.email');
      showAuthStatus('✓ Přihlášení úspěšné! Otevírám váš účet…', 'success');
      // Po přihlášení rovnou na účet – dřív se jen zavřelo okno a uživatel
      // neměl jasnou cestu, kde heslo změnit nebo spravovat tabule.
      const next = new URLSearchParams(window.location.search).get('next');
      const target = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
      setTimeout(() => {
        closeAuthModal();
        if (target) window.location.href = target;
        else updateAuthUI();
      }, 800);
    } else {
      showAuthStatus(data.error || 'Chyba přihlášení.', 'error');
      if (res.status === 401) markAuthField('loginPassword');
      if (res.status === 429) { setAuthDisabled(true); checkAccessStatus(); }
    }
  } catch {
    showAuthStatus('Chyba sítě.', 'error');
  }
  setBtnLoading(btn, false);
}

async function handleAuthRegister(e) {
  e.preventDefault();
  const val = id => (document.getElementById(id)?.value || '').trim();
  const firstName = val('regFirstName');
  const lastName = val('regLastName');
  const email = val('regEmail').toLowerCase();
  const password = document.getElementById('regPassword').value;
  const passwordConfirm = document.getElementById('regPasswordConfirm').value;
  const role = document.getElementById('regRole').value;
  const source = document.getElementById('regSource').value;
  const message = val('regMessage');
  const terms = document.getElementById('regTerms');

  clearAuthFieldMarks();
  const fail = (msg, fieldId) => {
    markAuthField(fieldId);
    showAuthStatus(msg, 'error');
    const el = document.getElementById(fieldId);
    if (el) el.focus({ preventScroll: true });
  };

  if (firstName.length < 2 || firstName.length > 50) return fail('Jméno musí mít 2–50 znaků.', 'regFirstName');
  if (lastName.length < 2 || lastName.length > 50) return fail('Příjmení musí mít 2–50 znaků.', 'regLastName');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail('Zadejte platný email.', 'regEmail');
  if (password.length < 6) return fail('Heslo musí mít alespoň 6 znaků.', 'regPassword');
  if (password !== passwordConfirm) return fail('Hesla se neshodují.', 'regPasswordConfirm');
  if (!role) return fail('Vyberte, kdo jste.', 'regRole');
  if (!source) return fail('Vyberte, kde jste se o projektu dozvěděli.', 'regSource');
  if (message.length > 500) return fail('Poznámka může mít nejvýš 500 znaků.', 'regMessage');
  if (terms && !terms.checked) {
    showAuthStatus('Potvrďte prosím souhlas se zpracováním osobních údajů.', 'error');
    terms.focus();
    return;
  }

  const btn = document.getElementById('registerBtn');
  setAuthDisabled(false);
  setBtnLoading(btn, true);

  const csrfToken = await getCsrfToken();
  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify({ firstName, lastName, email, source, role, message, password, plan: 'individual' })
    });
    const data = await res.json();
    if (res.ok) {
      const loginEmail = document.getElementById('loginEmail');
      if (loginEmail) loginEmail.value = email;
      document.getElementById('registerForm').reset();
      const strength = document.getElementById('pwStrength');
      if (strength) strength.style.display = 'none';
      if (data.emailSent === false) {
        showAuthStatus('✓ Účet je vytvořený. Přihlašuji tě… (Upozornění: ' + emailErrorText(data.emailErrorCode) + ')', 'warning');
      } else {
        showAuthStatus('✓ Účet je vytvořený. Přihlašuji tě…', 'success');
      }
      // Registrace rovnou vytvoří session, takže uživatel nemusí znovu zadávat heslo.
      setTimeout(() => { closeAuthModal(); updateAuthUI(); }, 700);
    } else {
      showAuthStatus(data.error || 'Registraci se nepodařilo dokončit.', 'error');
      if (res.status === 409) markAuthField('regEmail');
      if (res.status === 429) { setAuthDisabled(true); checkAccessStatus(); }
    }
  } catch {
    showAuthStatus('Chyba sítě. Zkuste to prosím znovu.', 'error');
  }
  setBtnLoading(btn, false);
}

let authPromptShown = false;

async function updateAuthUI() {
  const loginBtn = document.querySelector('.cta-group button[onclick*="openAuthModal"]');
  const navAuth = document.getElementById('navAuthLink');
  const navCta = document.getElementById('navRegisterCta');
  const wantsLogin = new URLSearchParams(window.location.search).get('prihlaseni') === '1';

  const setNav = (user) => {
    // Přihlášený uživatel nepotřebuje výzvu k registraci.
    if (navCta) navCta.hidden = !!user;
    if (!navAuth) return;
    if (user) {
      navAuth.textContent = 'Můj účet';
      navAuth.setAttribute('href', '/ucet');
      navAuth.title = 'Otevřít můj účet';
      navAuth.onclick = null;
    } else {
      navAuth.textContent = 'Přihlásit se';
      navAuth.setAttribute('href', '#');
      navAuth.title = '';
      navAuth.onclick = (event) => { event.preventDefault(); openAuthModal('login'); };
    }
  };

  const setHero = (user) => {
    if (!loginBtn) return;
    loginBtn.textContent = user ? 'Můj účet' : 'Vytvořit účet';
    loginBtn.title = user ? 'Otevřít můj účet' : '';
    loginBtn.onclick = user
      ? () => { window.location.href = '/ucet'; }
      : () => openAuthModal('register');
  };

  try {
    const res = await fetch('/api/me', { credentials: 'include' });
    if (res.ok) {
      const data = await res.json();
      const user = data.user;
      setNav(user);
      setHero(user);
      // Přihlášený uživatel, který přišel na ?prihlaseni=1, patří na účet.
      if (wantsLogin && !authPromptShown) {
        authPromptShown = true;
        window.location.replace('/ucet');
        return;
      }
      // Trvalé přesměrování na tabuli po dřívějším otevření jejího menu.
      const path = window.location.pathname || '/';
      const isPresentationPage = !path.startsWith('/tabule') && !path.startsWith('/ucet') && !path.startsWith('/admin') && !path.startsWith('/api');
      const canOpenBoard = user && (data.status === 'approved' || data.status === 'active') && (data.boardLimit || 0) > 0;
      if (isPresentationPage && canOpenBoard && data.openBoardOnVisit && !window.__boardRedirectDone) {
        window.__boardRedirectDone = true;
        try { sessionStorage.setItem('cdTabule.menu.v1', '1'); } catch (e) {}
        window.location.replace('/tabule/');
        return;
      }
    } else {
      setNav(null);
      setHero(null);
      if (wantsLogin && !authPromptShown) {
        authPromptShown = true;
        openAuthModal('login');
        showAuthStatus('Pro zobrazení účtu se nejdřív přihlaste.', 'error');
      }
    }
  } catch {
    setNav(null);
    setHero(null);
  }
}

function showForgotPassword() {
  showAuthStatus('Heslo vám obnovíme ručně. Napište na matyas.kiss@outlook.cz z adresy, kterou jste se registrovali.', 'error');
}

// ---------- Tabule (board) URL ----------
// Změňte na subdoménu, kde běží živá tabule (např. https://tabule.vasedomena.cz/)
const TABULE_URL = 'https://tabule-two.vercel.app/tabule/';

function initTabuleLinks() {
  const iframe = document.getElementById('boardFrame');
  const boardSrc = '/tabule/?key=3444&mode=dep&kiosk=1&demo=1';
  // Nastavovat src znovu stejnou adresou zbytečně ruší a znovu načítá tabuli.
  if (iframe && iframe.getAttribute('src') !== boardSrc) {
    iframe.src = boardSrc;
  }
  document.querySelectorAll('.tabule-link').forEach(a => {
    a.href = TABULE_URL;
  });
}

document.addEventListener('DOMContentLoaded', initTabuleLinks);
if (document.readyState !== 'loading') initTabuleLinks();

// Initialize auth UI
document.addEventListener('DOMContentLoaded', updateAuthUI);
if (document.readyState !== 'loading') updateAuthUI();

// ---------- Parallax on hero (subtle) ----------
const hero = document.querySelector('.hero');
window.addEventListener('scroll', () => {
  if (hero && !prefersReducedMotion) {
    const scrolled = window.pageYOffset;
    const rate = scrolled * 0.3;
    hero.style.backgroundPosition = `center ${rate}px`;
  }
});

// ---------- Cookie lišta ----------
// Ukládáme jen technické cookies; lišta se zobrazí jednou a volbu si pamatuje.
(function initCookieBar() {
  const bar = document.getElementById('cookieBar');
  const accept = document.getElementById('cookieAccept');
  if (!bar || !accept) return;

  let agreed = false;
  try { agreed = localStorage.getItem('tabule.cookies') === '1'; } catch { /* soukromý režim */ }
  if (agreed) return;

  bar.hidden = false;
  requestAnimationFrame(() => bar.classList.add('show'));

  accept.addEventListener('click', () => {
    try { localStorage.setItem('tabule.cookies', '1'); } catch { /* nevadí */ }
    bar.classList.remove('show');
    setTimeout(() => { bar.hidden = true; }, 450);
  });
})();
// ---------- Otevření tabule a trvalé přesměrování ----------
async function setBoardRedirect(enabled) {
  try {
    const me = await fetch('/api/me', { credentials: 'include' });
    if (me.ok) {
      const csrfToken = await getCsrfToken();
      await fetch('/api/account/board-redirect', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify({ enabled: !!enabled })
      });
    }
  } catch (e) { /* best effort */ }
  try { localStorage.setItem('tabule.openBoardOnVisit', enabled ? '1' : '0'); } catch (e) {}
}

function openBoard() {
  fetch('/api/me', { credentials: 'include' })
    .then(async res => {
      if (res.ok) {
        const data = await res.json();
        const status = data.status || (data.user && data.user.status);
        if (status === 'approved' || status === 'active') {
          window.location.href = '/tabule/';
          return;
        }
        window.location.href = '/ucet';
        return;
      }
      window.location.href = '/tabule/?demo=1';
    })
    .catch(() => { window.location.href = '/tabule/?demo=1'; });
}

// Pozorování kliknutí na „Otevřít panel“ v náhledu tabule: nastaví trvalé přesměrování.
(function bindBoardPreviewPanelOpen() {
  const frame = document.getElementById('boardFrame');
  if (!frame) return;
  frame.addEventListener('load', function () {
    try {
      const doc = frame.contentDocument;
      if (!doc) return;
      const btn = doc.getElementById('panelOpen');
      if (!btn || btn.dataset.boardPrefBound === '1') return;
      btn.dataset.boardPrefBound = '1';
      btn.addEventListener('click', function () {
        try { frame.contentWindow.sessionStorage.setItem('cdTabule.menu.v1', '1'); } catch (e) {}
        setBoardRedirect(true);
      });
    } catch (e) { /* cross-origin or not ready */ }
  });
})();
