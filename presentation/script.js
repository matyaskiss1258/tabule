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
    const res = await fetch('/api/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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

// ---------- Parallax on hero (subtle) ----------
const hero = document.querySelector('.hero');
window.addEventListener('scroll', () => {
  if (hero) {
    const scrolled = window.pageYOffset;
    const rate = scrolled * 0.3;
    hero.style.backgroundPosition = `center ${rate}px`;
  }
});