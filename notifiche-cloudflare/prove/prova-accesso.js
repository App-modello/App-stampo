/* Prova dell'accesso a Google e della notifica, con una chiave finta creata al momento: node prove/prova-accesso.js */
import assert from 'node:assert';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { Google } from '../src/google.js';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const env = { CHIAVE_X: JSON.stringify({ private_key: privateKey, private_key_id: 'k1', client_email: 'prova@x.iam.gserviceaccount.com' }) };
let accessi = 0, ultimo = null, risposta = { stato: 200, testo: '{}' };
globalThis.fetch = async (url, o) => {
  if (String(url).includes('oauth2')) {
    accessi++;
    const jwt = new URLSearchParams(o.body).get('assertion'), [h, p, f] = jwt.split('.');
    assert.ok(createVerify('RSA-SHA256').update(h + '.' + p).verify(publicKey, Buffer.from(f, 'base64url')), 'firma');
    const c = JSON.parse(Buffer.from(p, 'base64url'));
    assert.equal(c.iss, 'prova@x.iam.gserviceaccount.com'); assert.equal(c.exp - c.iat, 3600); assert.ok(/datastore/.test(c.scope) && /firebase\.messaging/.test(c.scope));
    return new Response('{"access_token":"tok","expires_in":3600}');
  }
  ultimo = { url: String(url), o, b: JSON.parse(o.body) }; return new Response(risposta.testo, { status: risposta.stato });
};
const t0 = process.cpuUsage();
const g = new Google(env, { id: 'x', progetto: 'p', chiave: 'CHIAVE_X' }, Date.now(), 36), m = { token: 't', titolo: 'T', corpo: 'C', pagina: 'pa', canale: 'salone', etichetta: 'avvabc', scade: 0 };
assert.equal(await g.notifica(m, Date.now()), 'ok');
const cpu = process.cpuUsage(t0);
assert.equal(ultimo.url, 'https://fcm.googleapis.com/v1/projects/p/messages:send'); assert.equal(ultimo.o.headers.Authorization, 'Bearer tok');
assert.equal(ultimo.b.validate_only, true, 'senza INVIO=vero non si consegna niente');
assert.equal(await g.notifica(m, Date.now()), 'ok'); assert.equal(accessi, 1, 'accesso riusato');
env.INVIO = 'vero'; await g.notifica(m, Date.now()); assert.equal(ultimo.b.validate_only, false);
risposta = { stato: 404, testo: '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}' }; assert.equal(await g.notifica(m, Date.now()), 'via');
risposta = { stato: 400, testo: '{"error":{"message":"The registration token is not a valid FCM registration token"}}' }; assert.equal(await g.notifica(m, Date.now()), 'via');
risposta = { stato: 400, testo: '{"error":{"message":"altro"}}' }; assert.ok((await g.notifica(m, Date.now())).startsWith('scarta'));
risposta = { stato: 429, testo: '{}' }; assert.equal(await g.notifica(m, Date.now()), 'riprova');
risposta = { stato: 401, testo: '{}' }; assert.equal(await g.notifica(m, Date.now()), 'riprova'); risposta = { stato: 200, testo: '{}' }; await g.notifica(m, Date.now()); assert.equal(accessi, 2, 'accesso rifatto dopo un rifiuto');
g.usate = 36; await assert.rejects(() => g.notifica(m, Date.now()), 'si ferma al limite di chiamate');
console.log('Accesso a Google: tutte le prove superate (primo accesso + notifica:', ((cpu.user + cpu.system) / 1000).toFixed(1), 'ms di calcolo su questo PC)');
