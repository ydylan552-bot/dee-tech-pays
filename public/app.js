'use strict';

const form       = document.getElementById('payForm');
const payBtn     = document.getElementById('payBtn');
const btnText    = document.getElementById('btnText');
const btnSpinner = document.getElementById('btnSpinner');
const formMsg    = document.getElementById('formMsg');
const tracker    = document.getElementById('tracker');
const statusIcon = document.getElementById('statusIcon');
const statusText = document.getElementById('statusText');
const receiptBox = document.getElementById('receiptBox');
const noteBox    = document.getElementById('noteBox');
const newPayBtn  = document.getElementById('newPayBtn');
const histList   = document.getElementById('histList');
const refreshBtn = document.getElementById('refreshBtn');

const statTotal   = document.getElementById('statTotal');
const statPaid    = document.getElementById('statPaid');
const statPending = document.getElementById('statPending');
const statAmount  = document.getElementById('statAmount');

let pollTimer = null;

// ── helpers ──────────────────────────────────────────────
function showMsg(text, type) {
  formMsg.textContent = text;
  formMsg.className   = 'msg ' + type;
  formMsg.classList.remove('hidden');
}
function clearMsg() {
  formMsg.className   = 'msg hidden';
  formMsg.textContent = '';
}
function setLoading(on) {
  payBtn.disabled = on;
  btnText.classList.toggle('hidden', on);
  btnSpinner.classList.toggle('hidden', !on);
}
function fmt(n) { return Number(n).toLocaleString('en-KE'); }
function badge(status) {
  const map = { Pending: 'badge-pending', Paid: 'badge-paid', Failed: 'badge-failed' };
  return '<span class="badge ' + (map[status] || 'badge-pending') + '">' + status + '</span>';
}
function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (s < 60)    return s + 's ago';
  if (s < 3600)  return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return new Date(iso).toLocaleDateString('en-KE');
}
function displayPhone(p) {
  // 254712345678 -> 0712 345 678
  if (!p) return '';
  const local = p.startsWith('254') ? '0' + p.slice(3) : p;
  return local.replace(/(\d{4})(\d{3})(\d{3})/, '$1 $2 $3');
}

// ── polling ───────────────────────────────────────────────
function startPolling(id, phone) {
  if (pollTimer) clearInterval(pollTimer);
  let tries = 0;
  const max = 36; // 3 min at 5 s intervals

  tracker.classList.remove('hidden');
  receiptBox.classList.add('hidden');
  noteBox.classList.add('hidden');
  newPayBtn.classList.add('hidden');
  statusIcon.textContent = '\u23F3';
  statusText.textContent = 'STK sent to ' + displayPhone(phone) + ' — waiting for PIN…';

  pollTimer = setInterval(async function () {
    tries++;
    try {
      const r = await fetch('/api/status/' + encodeURIComponent(id));
      if (!r.ok) return;
      const d = await r.json();

      if (d.status === 'Paid') {
        clearInterval(pollTimer);
        statusIcon.textContent = '\u2705';
        statusText.textContent = 'Payment received!';
        receiptBox.textContent = 'M-Pesa Receipt: ' + d.receipt;
        receiptBox.classList.remove('hidden');
        newPayBtn.classList.remove('hidden');
        loadHistory();
      } else if (d.status === 'Failed') {
        clearInterval(pollTimer);
        statusIcon.textContent = '\u274C';
        statusText.textContent = 'Payment failed';
        noteBox.textContent    = d.note || 'Request cancelled or timed out.';
        noteBox.classList.remove('hidden');
        newPayBtn.classList.remove('hidden');
        loadHistory();
      } else if (tries >= max) {
        clearInterval(pollTimer);
        statusIcon.textContent = '\u26A0\uFE0F';
        statusText.textContent = 'No response after 3 min — check the list below.';
        newPayBtn.classList.remove('hidden');
        loadHistory();
      }
    } catch (_) { /* network blip */ }
  }, 5000);
}

// ── form submit ───────────────────────────────────────────
form.addEventListener('submit', async function (e) {
  e.preventDefault();
  clearMsg();

  const phone     = document.getElementById('phone').value.trim();
  const amount    = parseInt(document.getElementById('amount').value, 10);
  const reference = (document.getElementById('reference').value.trim() || 'DEETECH').slice(0, 12);

  setLoading(true);
  try {
    const res  = await fetch('/api/prompt', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ phone, amount, reference })
    });
    const data = await res.json();
    if (!res.ok) {
      showMsg(data.error || 'Something went wrong.', 'error');
      return;
    }
    showMsg(data.message, 'success');
    form.reset();
    startPolling(data.id, phone);
    loadHistory();
  } catch (_) {
    showMsg('Network error — is the server running?', 'error');
  } finally {
    setLoading(false);
  }
});

// ── new payment ───────────────────────────────────────────
newPayBtn.addEventListener('click', function () {
  tracker.classList.add('hidden');
  clearMsg();
  document.getElementById('phone').focus();
});

// ── refresh button ────────────────────────────────────────
refreshBtn.addEventListener('click', function () {
  refreshBtn.style.transform  = 'rotate(360deg)';
  refreshBtn.style.transition = 'transform .4s';
  setTimeout(function () {
    refreshBtn.style.transform  = '';
    refreshBtn.style.transition = '';
  }, 400);
  loadHistory();
});

// ── history & stats ───────────────────────────────────────
async function loadHistory() {
  try {
    const res  = await fetch('/api/payments');
    const list = await res.json();

    const paid    = list.filter(function (p) { return p.status === 'Paid'; });
    const pending = list.filter(function (p) { return p.status === 'Pending'; });
    const total   = paid.reduce(function (s, p) { return s + p.amount; }, 0);

    statTotal.textContent   = list.length;
    statPaid.textContent    = paid.length;
    statPending.textContent = pending.length;
    statAmount.textContent  = 'KES ' + fmt(total);

    if (!list.length) {
      histList.innerHTML = '<p class="empty">No payments yet.</p>';
      return;
    }

    histList.innerHTML = list.map(function (p) {
      const cls  = (p.status || 'pending').toLowerCase();
      const note = (p.note && p.status !== 'Paid')
        ? '<span class="hist-note">' + p.note + '</span>' : '';
      const rcpt = p.receipt
        ? '<span class="receipt-tag">' + p.receipt + '</span>' : '';
      const cust = p.customerPhone
        ? '<span class="hist-cust">' + displayPhone(p.customerPhone) + '</span>'
        : (p.phone ? '<span class="hist-cust">' + displayPhone(p.phone) + '</span>' : '');
      return '<div class="hist-item ' + cls + '">'
        +   '<div class="hist-left">'
        +     '<span class="hist-amount">KES ' + fmt(p.amount) + '</span>'
        +     cust
        +     '<span class="hist-ref">' + (p.reference || '') + '</span>'
        +     note
        +     '<span class="hist-time">' + timeAgo(p.time) + '</span>'
        +   '</div>'
        +   '<div class="hist-right">'
        +     badge(p.status)
        +     rcpt
        +   '</div>'
        + '</div>';
    }).join('');
  } catch (_) {
    histList.innerHTML = '<p class="empty">Could not load history.</p>';
  }
}

// ── init ──────────────────────────────────────────────────
loadHistory();
setInterval(loadHistory, 15000);
