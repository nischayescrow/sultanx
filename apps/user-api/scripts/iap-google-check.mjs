// Play Developer API check for IAP (M18 / M19): finds why verify logs "Google Play request failed (401)".
// Read-only. Never prints the service-account key or any access token.
//
//   node --env-file=.env scripts/iap-google-check.mjs
//   node --env-file=.env scripts/iap-google-check.mjs --product rg_999 --token <purchaseToken>
//
// Steps: 1 config · 2 OAuth token (the key) · 3 app access (View app information)
//        · 4 financial access (purchases / voided: View financial data) · 5 optional: one real purchase.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { GoogleAuth } = require('google-auth-library');

const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

const ok = (s) => console.log(`  OK    ${s}`);
const bad = (s) => console.log(`  FAIL  ${s}`);

function reason(e) {
  const status = e?.response?.status ?? 'network';
  const d = e?.response?.data;
  let why = '';
  if (typeof d?.error === 'string') why = [d.error, d.error_description].filter(Boolean).join(': ');
  else if (d?.error) why = [d.error.errors?.[0]?.reason ?? d.error.status, d.error.message].filter(Boolean).join(': ');
  return `${status} ${why || e?.message || ''}`.trim();
}

async function main() {
  console.log('1 · Config');
  const pkg = process.env.GOOGLE_PLAY_PACKAGE_NAME;
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT;
  const validator = process.env.IAP_VALIDATOR ?? 'google';
  console.log(`  IAP_VALIDATOR=${validator}  IAP_ALLOW_TEST_PURCHASES=${process.env.IAP_ALLOW_TEST_PURCHASES ?? 'false'}`);
  if (!pkg) return bad('GOOGLE_PLAY_PACKAGE_NAME is not set');
  ok(`package ${pkg}${pkg === 'com.sultanx.royaldrift' ? '' : '  (expected com.sultanx.royaldrift)'}`);
  if (!raw) return bad('GOOGLE_PLAY_SERVICE_ACCOUNT is not set');
  let creds;
  try {
    creds = JSON.parse(raw.trim().startsWith('{') ? raw : readFileSync(raw, 'utf8'));
  } catch {
    return bad('GOOGLE_PLAY_SERVICE_ACCOUNT is neither valid JSON nor a readable JSON file');
  }
  if (creds.type !== 'service_account' || !creds.client_email || !creds.private_key) {
    return bad('the JSON is not a service-account key (needs type, client_email, private_key)');
  }
  if (!creds.private_key.includes('\n')) {
    bad('private_key has no real line breaks (pasted with literal \\n?): the token request will fail');
  }
  ok(`service account ${creds.client_email} (project ${creds.project_id ?? '?'})`);

  console.log('2 · OAuth token (is the key valid?)');
  const auth = new GoogleAuth({ credentials: creds, scopes: [SCOPE] });
  const client = await auth.getClient();
  try {
    const t = await client.getAccessToken();
    if (!t?.token) return bad('no token returned');
    ok('token issued (the key works)');
  } catch (e) {
    bad(`token request refused: ${reason(e)}`);
    console.log('        → the key is wrong, disabled or deleted, or the service account is disabled: make a new JSON key.');
    return;
  }

  const get = async (path) => (await client.request({ url: `${API}/applications/${encodeURIComponent(pkg)}${path}` })).data;

  console.log('3 · App access (Play Console › Users and permissions › this app: View app information)');
  try {
    const d = await get('/subscriptions?pageSize=10');
    const ids = (d.subscriptions ?? []).map((s) => s.productId);
    ok(`subscriptions listed: ${ids.length ? ids.join(', ') : '(none yet)'}`);
  } catch (e) {
    bad(`refused: ${reason(e)}`);
    hint(e);
  }

  console.log('4 · Financial access (View financial data, orders and cancellation survey responses: purchases + refunds)');
  try {
    const d = await get('/purchases/voidedpurchases?maxResults=1');
    ok(`voided purchases readable (${(d.voidedPurchases ?? []).length} in the first page)`);
  } catch (e) {
    bad(`refused: ${reason(e)}`);
    hint(e);
  }

  const product = arg('product');
  const token = arg('token');
  if (product && token) {
    console.log(`5 · One purchase: ${product}`);
    try {
      const sub = ['falcon_vault', 'royal_vault', 'vip'].includes(product);
      const d = await get(sub ? `/purchases/subscriptionsv2/tokens/${encodeURIComponent(token)}` : `/purchases/products/${encodeURIComponent(product)}/tokens/${encodeURIComponent(token)}`);
      ok(sub ? `state ${d.subscriptionState}` : `purchaseState ${d.purchaseState} (0 = purchased), purchaseType ${d.purchaseType ?? 'real'} (0 = test)`);
    } catch (e) {
      bad(`refused: ${reason(e)}`);
      hint(e);
    }
  }
}

function hint(e) {
  const s = e?.response?.status;
  if (s === 401 || s === 403) {
    const msg = JSON.stringify(e?.response?.data ?? '');
    if (/has not been used|disabled|SERVICE_DISABLED/i.test(msg)) {
      console.log('        → enable "Google Play Android Developer API" in that Google Cloud project.');
    } else {
      console.log('        → Play Console › Users and permissions: invite this service-account email for the app with the');
      console.log('          permissions above. New grants can take up to 24 h; editing and saving any in-app product');
      console.log('          (e.g. its description) usually applies them at once.');
    }
  } else if (s === 404) {
    console.log('        → no app with this package in the developer account the service account was invited to.');
  }
}

main().catch((e) => {
  console.log(`  FAIL  unexpected: ${e?.message ?? e}`);
  process.exitCode = 1;
});
