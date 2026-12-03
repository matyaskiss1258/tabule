// ---------- Navigation ----------
function toggleNav() {
  document.getElementById('navLinks').classList.toggle('open');
}

document.querySelectorAll('.nav-links a').forEach(link => {
  link.addEventListener('click', () => {
    document.getElementById('navLinks').classList.remove('open');
  });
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
  document.querySelectorAll('.faq-item.open').forEach(el => el.classList.remove('open'));
  if (!isOpen) item.classList.add('open');
}

// ---------- Form submission helper (backend API) ----------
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
      statusEl.style.color = '#28a745';
      statusEl.textContent = successMsg;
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

// ---------- Registration Form ----------
async function handleRegistration(e) {
  e.preventDefault();
  const form = e.target;
  const status = document.getElementById('regStatus');
  const data = {
    firstName: form.firstName.value,
    lastName: form.lastName.value,
    email: form.email.value,
    source: form.source.value,
    role: form.role.value,
    message: form.message.value
  };
  const success = await submitForm('/api/register', data, status, 'Registrace odeslána! Děkujeme za zájem o projekt Tabule.');
  if (success) {
    form.reset();
  }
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
    const target = document.querySelector(this.getAttribute('href'));
    if (target) {
      e.preventDefault();
      const offset = 80;
      const top = target.getBoundingClientRect().top + window.pageYOffset - offset;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  });
});

// ---------- Active nav highlight ----------
const sections = document.querySelectorAll('section[id]');
const navLinks = document.querySelectorAll('.nav-links a');

window.addEventListener('scroll', () => {
  let current = '';
  sections.forEach(section => {
    const sectionTop = section.offsetTop - 120;
    if (window.pageYOffset >= sectionTop) {
      current = section.getAttribute('id');
    }
  });
  navLinks.forEach(link => {
    if (link.getAttribute('href') === '#' + current) {
      link.classList.add('active');
    } else {
      link.classList.remove('active');
    }
  });
});

// ---------- Tabule je veřejná pro všechny ----------
// (přístupová kontrola odstraněna)

// ---------- Scroll Progress Bar ----------
window.addEventListener('scroll', () => {
  const scrollTop = window.scrollY;
  const docHeight = document.documentElement.scrollHeight - window.innerHeight;
  const progress = (scrollTop / docHeight) * 100;
  const bar = document.getElementById('scrollProgress');
  if (bar) bar.style.width = progress + '%';

  // Back to top button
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
});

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
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify({ name: 'Newsletter', email, message: 'Přihlášení k odběru novinek' })
    });
    if (res.ok) {
      status.style.color = '#28a745';
      status.textContent = '✓ Přihlášeno k odběru novinek!';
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
(function() {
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

// ---------- Typewriter effect for hero subtitle ----------
(function() {
  const subtitle = document.querySelector('.hero .subtitle');
  if (!subtitle) return;
  const text = subtitle.textContent;
  subtitle.textContent = '';
  subtitle.style.borderRight = '2px solid var(--accent)';
  let i = 0;
  function type() {
    if (i < text.length) {
      subtitle.textContent += text.charAt(i);
      i++;
      setTimeout(type, 20);
    } else {
      setTimeout(() => { subtitle.style.borderRight = 'none'; }, 1000);
    }
  }
  setTimeout(type, 1500);
})();

// ---------- Auth Modal ----------
function openAuthModal(tab) {
  const modal = document.getElementById('authModal');
  if (modal) {
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    if (tab) switchAuthTab(tab);
  }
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
    t.classList.toggle('active', t.dataset.tab === tab);
  });
  document.querySelectorAll('.auth-form').forEach(f => {
    f.classList.toggle('active', f.id === tab + 'Form');
  });
  const status = document.getElementById('authStatus');
  if (status) { status.style.display = 'none'; status.className = 'auth-status'; }
}

function togglePw(inputId, btn) {
  const input = document.getElementById(inputId);
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = '🙈';
  } else {
    input.type = 'password';
    btn.textContent = '👁';
  }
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

async function getCsrfToken() {
  try {
    const res = await fetch('/api/csrf-token', { credentials: 'include' });
    const data = await res.json();
    return data.csrfToken;
  } catch { return null; }
}

async function handleLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('loginBtn');
  const btnText = btn.querySelector('.btn-text');
  const btnLoader = btn.querySelector('.btn-loader');
  btnText.style.display = 'none';
  btnLoader.style.display = 'inline';
  btn.disabled = true;

  const email = document.getElementById('loginEmail').value;
  const password = document.getElementById('loginPassword').value;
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
      showAuthStatus('✓ Přihlášení úspěšné!', 'success');
      setTimeout(() => { closeAuthModal(); updateAuthUI(); }, 1000);
    } else {
      showAuthStatus(data.error || 'Chyba přihlášení.', 'error');
    }
  } catch {
    showAuthStatus('Chyba sítě.', 'error');
  }
  btnText.style.display = 'inline';
  btnLoader.style.display = 'none';
  btn.disabled = false;
}

async function handleAuthRegister(e) {
  e.preventDefault();
  const btn = document.getElementById('registerBtn');
  const btnText = btn.querySelector('.btn-text');
  const btnLoader = btn.querySelector('.btn-loader');
  btnText.style.display = 'none';
  btnLoader.style.display = 'inline';
  btn.disabled = true;

  const firstName = document.getElementById('regFirstName').value;
  const lastName = document.getElementById('regLastName').value;
  const email = document.getElementById('regEmail').value;
  const password = document.getElementById('regPassword').value;
  const passwordConfirm = document.getElementById('regPasswordConfirm').value;
  const role = document.getElementById('regRole').value;
  const source = document.getElementById('regSource').value;
  const message = document.getElementById('regMessage').value;

  if (password !== passwordConfirm) {
    showAuthStatus('Hesla se neshodují.', 'error');
    btnText.style.display = 'inline';
    btnLoader.style.display = 'none';
    btn.disabled = false;
    return;
  }
  if (password.length < 6) {
    showAuthStatus('Heslo musí mít alespoň 6 znaků.', 'error');
    btnText.style.display = 'inline';
    btnLoader.style.display = 'none';
    btn.disabled = false;
    return;
  }

  const csrfToken = await getCsrfToken();
  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      body: JSON.stringify({ firstName, lastName, email, source, role, message, password })
    });
    const data = await res.json();
    if (res.ok) {
      showAuthStatus('✓ Registrace úspěšná! Můžete se přihlásit.', 'success');
      document.getElementById('registerForm').reset();
      setTimeout(() => switchAuthTab('login'), 2000);
    } else {
      showAuthStatus(data.error || 'Chyba registrace.', 'error');
    }
  } catch {
    showAuthStatus('Chyba sítě.', 'error');
  }
  btnText.style.display = 'inline';
  btnLoader.style.display = 'none';
  btn.disabled = false;
}

async function updateAuthUI() {
  const loginBtn = document.querySelector('.cta-group button[onclick*="openAuthModal"]');
  if (!loginBtn) return;
  try {
    const res = await fetch('/api/me', { credentials: 'include' });
    if (res.ok) {
      const data = await res.json();
      const user = data.user;
      loginBtn.textContent = '👤 ' + user.firstName;
      loginBtn.onclick = async () => {
        if (confirm('Odhlásit se?')) {
          const csrfToken = await getCsrfToken();
          await fetch('/api/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken }, credentials: 'include' });
          updateAuthUI();
        }
      };
    } else {
      loginBtn.textContent = '🔐 Přihlásit se';
      loginBtn.onclick = () => openAuthModal('login');
    }
  } catch {
    loginBtn.textContent = '🔐 Přihlásit se';
    loginBtn.onclick = () => openAuthModal('login');
  }
}

// ---------- Social Login (Google / Apple) ----------
let GOOGLE_CLIENT_ID = '';
let googleBtnContainer = null;

async function loadAuthConfig() {
  try {
    const res = await fetch('/api/auth/config');
    const data = await res.json();
    GOOGLE_CLIENT_ID = data.googleClientId || '';
  } catch (e) {
    console.warn('Auth config load failed', e);
  }
  // Init SDKs (may load async)
  setTimeout(initSocialSDKs, 1000);
}

function initSocialSDKs() {
  // Google
  if (GOOGLE_CLIENT_ID && window.google && window.google.accounts && window.google.accounts.id && !googleBtnContainer) {
    try {
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (response) => handleGoogleCredential(response),
        auto_select: false,
        cancel_on_tap_outside: true
      });
      googleBtnContainer = document.createElement('div');
      googleBtnContainer.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;';
      document.body.appendChild(googleBtnContainer);
      window.google.accounts.id.renderButton(googleBtnContainer, { theme: 'outline', size: 'large', type: 'standard' });
    } catch (e) {
      console.warn('Google init failed', e);
    }
  }
}

async function handleGoogleCredential(response) {
  await socialAuth('google', response.credential);
}

async function socialAuth(provider, credential) {
  try {
    const csrfToken = await getCsrfToken();
    const body = { credential };
    const res = await fetch('/api/auth/' + provider, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken || '' },
      credentials: 'include',
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (res.ok) {
      showAuthStatus('✓ Přihlášení úspěšné!', 'success');
      setTimeout(() => { closeAuthModal(); updateAuthUI(); }, 800);
    } else {
      showAuthStatus(data.error || 'Chyba přihlášení.', 'error');
    }
  } catch (err) {
    console.error(err);
    showAuthStatus('Chyba sítě.', 'error');
  }
}

function socialLogin(provider) {
  if (provider === 'google') {
    if (!GOOGLE_CLIENT_ID) {
      showAuthStatus('Google přihlášení není nakonfigurováno. Nastavte GOOGLE_CLIENT_ID v .env.', 'error');
      return;
    }
    // Try clicking the rendered Google button
    const btn = googleBtnContainer && googleBtnContainer.querySelector('div[role="button"]');
    if (btn) {
      btn.click();
    } else if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.prompt();
    } else {
      showAuthStatus('Google SDK se načítá, zkuste to za chvíli.', 'error');
    }
  } else {
    showAuthStatus('Přihlášení přes ' + provider + ' bude brzy dostupné.', 'error');
  }
}

function showForgotPassword() {
  showAuthStatus('Obnovení hesla bude brzy dostupné. Kontaktujte matyas.kiss@outlook.cz', 'error');
}

// ---------- Tabule (board) URL ----------
// Změňte na subdoménu, kde běží živá tabule (např. https://tabule.vasedomena.cz/)
const TABULE_URL = 'https://tabule-two.vercel.app/tabule/';

function initTabuleLinks() {
  const iframe = document.getElementById('boardFrame');
  if (iframe) {
    const base = TABULE_URL.endsWith('/') ? TABULE_URL.slice(0, -1) : TABULE_URL;
    iframe.src = base + '/?key=3444&mode=dep&kiosk=1&demo=1';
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

// Load social login config
document.addEventListener('DOMContentLoaded', loadAuthConfig);
if (document.readyState !== 'loading') loadAuthConfig();

// ---------- Parallax on hero (subtle) ----------
const hero = document.querySelector('.hero');
window.addEventListener('scroll', () => {
  if (hero) {
    const scrolled = window.pageYOffset;
    const rate = scrolled * 0.3;
    hero.style.backgroundPosition = `center ${rate}px`;
  }
});