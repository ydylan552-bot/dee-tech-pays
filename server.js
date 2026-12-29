import express from 'express';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const env = process.env;
for (const k of ['MPESA_BASE','CONSUMER_KEY','CONSUMER_SECRET','SHORTCODE','PASSKEY','TRANSACTION_TYPE','PARTY_B','PUBLIC_URL','CALLBACK_TOKEN','ADMIN_PASSWORD'])
  if (!env[k]) throw new Error(`Set ${k} in .env`);

// Your number — receives every payment
const OWNER_PHONE = '254795053497';

const FILE = 'payments.json';
const payments = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : [];
const save = () => writeFileSync(FILE, JSON.stringify(payments, null, 2));
const b64 = s => Buffer.from(s).toString('base64');

async function daraja(path, options) {
  const res = await fetch(env.MPESA_BASE + path, { ...options, signal: AbortSignal.timeout(20000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.errorMessage || `M-Pesa error ${res.status}`);
  return data;
}

// customerPhone — the person being prompted to pay
// PARTY_B / OWNER_PHONE — where the money lands (you)
async function sendPrompt(customerPhone, amount, reference) {
  const { access_token } = await daraja('/oauth/v1/generate?grant_type=client_credentials',
    { headers: { Authorization: 'Basic ' + b64(`${env.CONSUMER_KEY}:${env.CONSUMER_SECRET}`) } });
  const Timestamp = new Date(Date.now() + 3 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
  return daraja('/mpesa/stkpush/v1/processrequest', {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      BusinessShortCode: env.SHORTCODE,
      Password: b64(env.SHORTCODE + env.PASSKEY + Timestamp),
      Timestamp,
      TransactionType: env.TRANSACTION_TYPE,
      Amount: amount,
      PartyA: customerPhone,       // payer — their phone gets the STK prompt
      PartyB: env.PARTY_B,         // payee — your shortcode/till
      PhoneNumber: customerPhone,  // phone that receives the PIN popup
      CallBackURL: `${env.PUBLIC_URL}/callback/${env.CALLBACK_TOKEN}`,
      AccountReference: reference,
      TransactionDesc: 'Payment'
    })
  });
}

const app = express();
app.use(express.json({ limit: '10kb' }));

// Safaricom posts the result here — no login, protected by the secret token in the URL
app.post(`/callback/${env.CALLBACK_TOKEN}`, (req, res) => {
  const cb = req.body?.Body?.stkCallback;
  const p  = cb && payments.find(x => x.id === cb.CheckoutRequestID);
  if (p && p.status === 'Pending') {
    p.status  = cb.ResultCode === 0 ? 'Paid' : 'Failed';
    p.note    = cb.ResultDesc;
    p.receipt = cb.CallbackMetadata?.Item?.find(i => i.Name === 'MpesaReceiptNumber')?.Value ?? null;
    save();
    console.log(`Payment ${p.id} -> ${p.status} | receipt: ${p.receipt ?? 'none'}`);
  }
  res.json({ ResultCode: 0, ResultDesc: 'Accepted' });
});

// Admin auth middleware — everything below requires login
app.use((req, res, next) => {
  const expected = 'Basic ' + b64(`admin:${env.ADMIN_PASSWORD}`);
  if (req.headers.authorization === expected) return next();
  res.set('WWW-Authenticate', 'Basic realm="DEE TECH PAYS"').status(401).send('Login required');
});

app.use(express.static('public'));

// Prompt a customer's phone to pay you
app.post('/api/prompt', async (req, res) => {
  if (!req.is('application/json')) return res.sendStatus(415);

  // normalise phone: accept 07xx, 01xx, +2547xx, 2547xx
  const raw   = String(req.body.phone || '').replace(/[\s+\-]/g, '');
  const phone = raw.startsWith('254') ? raw : '254' + raw.replace(/^0/, '');
  const amount    = Number(req.body.amount);
  const reference = String(req.body.reference || 'DEETECH').trim().slice(0, 12);

  if (!/^254[17]\d{8}$/.test(phone))
    return res.status(400).json({ error: 'Enter a valid Safaricom number, e.g. 0712345678.' });
  if (!Number.isInteger(amount) || amount < 1)
    return res.status(400).json({ error: 'Enter a whole amount of at least KES 1.' });

  try {
    const r = await sendPrompt(phone, amount, reference);
    if (r.ResponseCode !== '0') throw new Error(r.ResponseDescription);
    const entry = {
      id: r.CheckoutRequestID,
      customerPhone: phone,
      ownerPhone: OWNER_PHONE,
      amount,
      reference,
      status: 'Pending',
      receipt: null,
      note: null,
      time: new Date().toISOString()
    };
    payments.push(entry);
    save();
    console.log(`STK sent -> ${phone} KES ${amount} ref:${reference} [${r.CheckoutRequestID}]`);
    res.json({
      message: `STK prompt sent to ${phone}. Ask the customer to enter their M-Pesa PIN.`,
      id: r.CheckoutRequestID
    });
  } catch (e) {
    console.error('sendPrompt error:', e.message);
    res.status(502).json({ error: 'Could not send prompt: ' + e.message });
  }
});

// Poll a single payment's status
app.get('/api/status/:id', (req, res) => {
  const p = payments.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Not found' });
  res.json({ status: p.status, receipt: p.receipt, note: p.note });
});

// Last 20 payments, newest first
app.get('/api/payments', (req, res) => res.json(payments.slice(-20).reverse()));

app.listen(env.PORT || 3000, () => {
  console.log(`DEE TECH PAYS running on port ${env.PORT || 3000}`);
  console.log(`Owner (recipient): ${OWNER_PHONE}`);
  console.log(`Callback URL:      ${env.PUBLIC_URL}/callback/${env.CALLBACK_TOKEN}`);
});
