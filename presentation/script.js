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
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
  const success = await submitForm('/api/register', data, status, 'Registrace odeslána! Brzy se vám ozveme s přístupem k tabuli.');
  if (success) {
    // Uložit email do localStorage po úspěšné registraci
    localStorage.setItem('tabule_user_email', data.email);
    localStorage.setItem('tabule_user_name', data.firstName + ' ' + data.lastName);
    localStorage.setItem('tabule_registered_at', new Date().toISOString());
    updateAccessUI();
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

// ---------- Access Control ----------
function isRegistered() {
  return !!localStorage.getItem('tabule_user_email');
}

function getRegisteredUser() {
  return {
    email: localStorage.getItem('tabule_user_email'),
    name: localStorage.getItem('tabule_user_name'),
    registeredAt: localStorage.getItem('tabule_registered_at')
  };
}

function updateAccessUI() {
  const registered = isRegistered();
  const user = getRegisteredUser();

  // Hero CTA button
  const heroCta = document.querySelector('.hero .cta-group');
  if (heroCta) {
    const tryBtn = heroCta.querySelector('a[href*="tabule-two.vercel.app"]');
    if (tryBtn) {
      if (registered) {
        tryBtn.style.display = 'inline-flex';
        tryBtn.innerHTML = '▶ Otevřít tabuli';
        tryBtn.href = 'https://tabule-two.vercel.app/';
        tryBtn.target = '_blank';
      } else {
        tryBtn.style.display = 'inline-flex';
        tryBtn.innerHTML = '🔒 Registrovat se pro přístup';
        tryBtn.href = '#registrace';
        tryBtn.target = '_self';
        tryBtn.classList.remove('btn-primary');
        tryBtn.classList.add('btn-secondary');
      }
    }
  }

  // Board wrapper (live board preview)
  const boardWrapper = document.getElementById('boardWrapper');
  const boardCaption = document.getElementById('boardCaption');
  const accessPrompt = document.getElementById('accessPrompt');
  if (boardWrapper) {
    if (registered) {
      boardWrapper.style.display = 'block';
      if (boardCaption) boardCaption.style.display = 'block';
      if (accessPrompt) accessPrompt.style.display = 'none';
    } else {
      boardWrapper.style.display = 'none';
      if (boardCaption) boardCaption.style.display = 'none';
      if (accessPrompt) accessPrompt.style.display = 'block';
    }
  }

  // Registration status badge in hero
  let badge = document.getElementById('accessBadge');
  if (!badge) {
    badge = document.createElement('div');
    badge.id = 'accessBadge';
    badge.style.cssText = 'margin-top:16px;font-size:0.9rem;';
    const heroContent = document.querySelector('.hero-content');
    if (heroContent) heroContent.appendChild(badge);
  }
  if (registered) {
    badge.innerHTML = '<span style="color:#28a745;font-weight:600;">✓ Registrováno jako ' + user.name + ' (' + user.email + ')</span> · <a href="#" onclick="logoutAccess();return false;" style="color:var(--text-dim);">Odhlásit</a>';
  } else {
    badge.innerHTML = '<span style="color:var(--accent);">⚠ Pro přístup k tabuli se registrujte níže</span>';
  }

  // Footer link
  const footerTabuleLink = document.querySelector('.footer .links a[href*="tabule-two.vercel.app"]');
  if (footerTabuleLink) {
    footerTabuleLink.style.display = registered ? 'inline' : 'none';
  }
}

function logoutAccess() {
  if (confirm('Opravdu se odhlásit? Přístup k tabuli bude odebrán.')) {
    localStorage.removeItem('tabule_user_email');
    localStorage.removeItem('tabule_user_name');
    localStorage.removeItem('tabule_registered_at');
    updateAccessUI();
  }
}

// Initialize access UI on page load
document.addEventListener('DOMContentLoaded', updateAccessUI);
// Also run immediately in case DOM is already loaded
if (document.readyState !== 'loading') updateAccessUI();

// ---------- Parallax on hero (subtle) ----------
const hero = document.querySelector('.hero');
window.addEventListener('scroll', () => {
  if (hero) {
    const scrolled = window.pageYOffset;
    const rate = scrolled * 0.3;
    hero.style.backgroundPosition = `center ${rate}px`;
  }
});