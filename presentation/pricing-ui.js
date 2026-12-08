/* Kalkulačka licence a objednávka – navazuje na pricing.js (stejný výpočet jako server). */
import { calcLicense, PRICING, formatCzk } from './pricing.js';

const slider = document.getElementById('calcBoards');
const out = document.getElementById('calcBoardsOut');
const totalEl = document.getElementById('calcTotal');
const perEl = document.getElementById('calcPer');
const metaEl = document.getElementById('calcMeta');
const saveEl = document.getElementById('calcSave');
const compareEl = document.getElementById('calcCompare');
const buyBtn = document.getElementById('calcBuy');
const shareBtn = document.getElementById('calcShare');
const dialog = document.getElementById('orderDialog');
if (slider && dialog) init();

function init() {
  const params = new URLSearchParams(location.search);
  const initial = clamp(Number(params.get('tabule')) || 3);
  let boards = initial;
  let lastOrder = null;

  function clamp(n) {
    return Math.max(PRICING.baseBoards, Math.min(PRICING.maxBoards, Math.floor(n) || PRICING.baseBoards));
  }

  function render() {
    const price = calcLicense(boards);
    slider.value = String(boards);
    slider.style.setProperty('--fill', ((boards - PRICING.baseBoards) / (PRICING.maxBoards - PRICING.baseBoards) * 100) + '%');
    out.textContent = boards + ' tabulí';
    totalEl.textContent = formatCzk(price.total);
    perEl.textContent = price.perBoard.toLocaleString('cs-CZ', { maximumFractionDigits: 1 }) + ' Kč za tabuli';
    totalEl.classList.toggle('is-discount', price.rate > 0);
    saveEl.hidden = price.rate === 0;
    if (price.rate > 0) saveEl.textContent = '−' + Math.round(price.rate * 100) + ' %';
    metaEl.textContent = price.rate > 0
      ? price.tier.label + ' · sleva ' + formatCzk(price.discount) + ' z ' + formatCzk(price.list)
      : 'Bez slevy · ' + boards + ' tabulí';
    if (boards === 3) {
      compareEl.textContent = 'Nejmenší licence. Víc tabulí = lepší cena za kus.';
    } else if (price.nextTier) {
      const need = price.nextTier.min - boards;
      compareEl.textContent = 'Ještě ' + need + ' ' + (need === 1 ? 'tabule' : need < 5 ? 'tabule' : 'tabulí')
        + ' a budeš mít slevu ' + Math.round(price.nextTier.rate * 100) + ' %.';
    } else {
      compareEl.textContent = 'Nejlepší cena za tabuli. Od 25 tabulí navíc připravíme nabídku na míru.';
    }
    buyBtn.textContent = 'Objednat ' + boards + ' ' + (boards === 1 ? 'tabuli' : boards < 5 ? 'tabule' : 'tabulí');
    buyBtn.dataset.buy = String(boards);
    document.querySelectorAll('.calc-presets [data-boards]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.boards) === boards);
    });
  }

  function setBoards(value, push) {
    boards = clamp(value);
    render();
    if (push) {
      const url = new URL(location.href);
      if (boards === 3) url.searchParams.delete('tabule');
      else url.searchParams.set('tabule', String(boards));
      history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
  }

  slider.addEventListener('input', () => setBoards(slider.value, false));
  slider.addEventListener('change', () => setBoards(slider.value, true));
  document.querySelectorAll('.calc-presets [data-boards]').forEach(btn => {
    btn.addEventListener('click', () => setBoards(Number(btn.dataset.boards), true));
  });

  document.querySelectorAll('[data-buy]').forEach(btn => {
    btn.addEventListener('click', () => {
      const value = Number(btn.dataset.buy) || boards;
      setBoards(value, true);
      openOrder(boards);
    });
  });

  shareBtn.addEventListener('click', async () => {
    const url = new URL(location.href);
    if (boards === 3) url.searchParams.delete('tabule');
    else url.searchParams.set('tabule', String(boards));
    url.hash = 'cenik';
    try {
      await navigator.clipboard.writeText(url.href);
      shareBtn.textContent = 'Odkaz zkopírován ✓';
    } catch {
      shareBtn.textContent = url.href;
    }
    setTimeout(() => { shareBtn.textContent = 'Kopírovat odkaz na tuto konfiguraci'; }, 2600);
  });

  const formWrap = document.getElementById('orderFormWrap');
  const doneWrap = document.getElementById('orderDone');
  const form = document.getElementById('orderForm');
  const planSelect = document.getElementById('orderPlan');
  const schoolFields = document.getElementById('orderSchoolFields');
  const status = document.getElementById('orderStatus');
  const submit = document.getElementById('orderSubmit');
  const summary = document.getElementById('orderSummary');

  function openOrder(count) {
    lastOrder = null;
    formWrap.hidden = false;
    doneWrap.hidden = true;
    status.hidden = true;
    form.reset();
    planSelect.value = 'individual';
    schoolFields.hidden = true;
    document.getElementById('orderBoards').value = String(count);
    const price = calcLicense(count);
    summary.textContent = count + ' ' + (count < 5 ? 'tabule' : 'tabulí') + ' · ' + formatCzk(price.total) + ' jednorázově';
    document.getElementById('orderTitle').textContent = 'Objednat ' + count + ' ' + (count < 5 ? 'tabule' : 'tabulí');
    document.getElementById('orderLead').textContent = formatCzk(price.total) + ' jednorázově, bez předplatného.';
    dialog.showModal();
    document.getElementById('orderName').focus();
  }

  function closeOrder() {
    if (dialog.open) dialog.close();
  }

  planSelect.addEventListener('change', () => {
    schoolFields.hidden = planSelect.value !== 'school';
    document.getElementById('orderSchool').required = planSelect.value === 'school';
  });

  document.getElementById('orderClose').addEventListener('click', closeOrder);
  document.getElementById('orderDoneClose').addEventListener('click', closeOrder);
  dialog.addEventListener('click', e => {
    if (e.target === dialog) closeOrder();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    status.hidden = true;
    submit.disabled = true;
    submit.textContent = 'Odesílám…';
    try {
      const csrfRes = await fetch('/api/csrf-token', { credentials: 'include' });
      const csrf = (await csrfRes.json()).csrfToken;
      const res = await fetch('/api/order', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({
          name: document.getElementById('orderName').value,
          email: document.getElementById('orderEmail').value,
          plan: planSelect.value,
          boards: Number(document.getElementById('orderBoards').value),
          schoolName: document.getElementById('orderSchool').value,
          ico: document.getElementById('orderIco').value,
          note: document.getElementById('orderNote').value
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Objednávku se nepodařilo odeslat.');
      lastOrder = data;
      formWrap.hidden = true;
      doneWrap.hidden = false;
      document.getElementById('orderDoneText').innerHTML =
        'Díky! Objednávka <strong>' + escapeHtml(data.orderNumber) + '</strong> je uložená. '
        + 'Licence na <strong>' + data.boards + ' tabulí za ' + formatCzk(data.price.total) + '</strong> je připravená.';
      const pay = document.getElementById('orderPayment');
      if (data.payment) {
        pay.hidden = false;
        pay.innerHTML = '<strong>Platební údaje</strong>'
          + '<p>Číslo účtu: <b>' + escapeHtml(data.payment.iban) + '</b><br>'
          + 'Částka: <b>' + formatCzk(data.payment.amount) + '</b><br>'
          + 'Variabilní symbol: <b>' + escapeHtml(data.payment.variableSymbol) + '</b></p>';
      } else {
        pay.hidden = false;
        pay.innerHTML = '<strong>Platba</strong><p>Platební údaje pošlu na <b>'
          + escapeHtml(data.email) + '</b> do 24 hodin. Licence se aktivuje po připsání platby.</p>';
      }
    } catch (err) {
      status.textContent = err.message || 'Objednávku se nepodařilo odeslat.';
      status.className = 'form-msg err';
      status.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Odeslat objednávku';
    }
  });

  render();
}

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}
