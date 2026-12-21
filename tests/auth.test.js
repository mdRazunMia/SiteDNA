var test = require('node:test');
var assert = require('node:assert');

var store = {};
globalThis.chrome = {
  storage: {
    local: {
      get: function (key) {
        var out = {};
        if (key in store) out[key] = store[key];
        return Promise.resolve(out);
      },
      set: function (obj) { Object.assign(store, obj); return Promise.resolve(); },
      remove: function (key) { delete store[key]; return Promise.resolve(); }
    }
  }
};
globalThis.SITEDNA_CONFIG = { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_ANON_KEY: 'anon' };

var SiteAuth = require('../auth.js');

function jsonResponse(status, body) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status: status,
    json: function () { return Promise.resolve(body); }
  });
}

test.beforeEach(function () {
  store = {};
  globalThis.SITEDNA_CONFIG = { SUPABASE_URL: 'https://test.supabase.co', SUPABASE_ANON_KEY: 'anon' };
});

test('parseAuthRedirect reads fragment tokens', function () {
  var r = SiteAuth.parseAuthRedirect('https://x.chromiumapp.org/#access_token=a&refresh_token=r&expires_at=100&expires_in=3600');
  assert.strictEqual(r.access_token, 'a');
  assert.strictEqual(r.refresh_token, 'r');
  assert.strictEqual(r.expires_at, 100);
});

test('parseAuthRedirect reads error_description from query', function () {
  var r = SiteAuth.parseAuthRedirect('https://x.chromiumapp.org/?error=access_denied&error_description=Denied');
  assert.strictEqual(r.error, 'Denied');
});

test('isExpired', function () {
  assert.strictEqual(SiteAuth.isExpired({ expires_at: 1000 }, 950), true);
  assert.strictEqual(SiteAuth.isExpired({ expires_at: 1000 }, 900), false);
  assert.strictEqual(SiteAuth.isExpired(null, 0), true);
});

test('normalizeSession computes expires_at and maps user', function () {
  var s = SiteAuth.normalizeSession({
    access_token: 'a', refresh_token: 'r', expires_in: 3600,
    user: { id: 'u', email: 'e@x.com', user_metadata: { avatar_url: 'p', full_name: 'N' } }
  }, 10);
  assert.strictEqual(s.expires_at, 3610);
  assert.strictEqual(s.user.avatar_url, 'p');
  assert.strictEqual(s.user.name, 'N');
  assert.strictEqual(s.user.email, 'e@x.com');
});

test('getSession clears storage when refresh fails', async function () {
  store.sitedna_session = { access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  globalThis.fetch = function () { return jsonResponse(400, { error_description: 'bad refresh' }); };
  var s = await SiteAuth.getSession();
  assert.strictEqual(s, null);
  assert.ok(!('sitedna_session' in store));
});

test('getSession refreshes expired session and stores it', async function () {
  store.sitedna_session = { access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  globalThis.fetch = function (url) {
    assert.ok(url.indexOf('/auth/v1/token?grant_type=refresh_token') !== -1);
    return jsonResponse(200, {
      access_token: 'new', refresh_token: 'r2', expires_in: 3600,
      user: { id: 'u', email: 'e@x.com', user_metadata: {} }
    });
  };
  var s = await SiteAuth.getSession();
  assert.strictEqual(s.access_token, 'new');
  assert.strictEqual(store.sitedna_session.refresh_token, 'r2');
});

test('signUp without access_token needs confirmation', async function () {
  globalThis.fetch = function () { return jsonResponse(200, { id: 'u', email: 'e@x.com' }); };
  var r = await SiteAuth.signUp('e@x.com', 'pw123456');
  assert.strictEqual(r.session, null);
  assert.strictEqual(r.needsConfirmation, true);
  assert.ok(!('sitedna_session' in store));
});

test('isConfigured false with placeholders', function () {
  globalThis.SITEDNA_CONFIG = { SUPABASE_URL: 'YOUR_SUPABASE_URL', SUPABASE_ANON_KEY: 'YOUR_SUPABASE_ANON_KEY' };
  assert.strictEqual(SiteAuth.isConfigured(), false);
});

test('getSession keeps stored session when refresh returns 503', async function () {
  var stored = { access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  store.sitedna_session = stored;
  globalThis.fetch = function () { return jsonResponse(503, { message: 'down' }); };
  var s = await SiteAuth.getSession();
  assert.deepStrictEqual(s, stored);
  assert.deepStrictEqual(store.sitedna_session, stored);
});

test('getSession keeps stored session on network error', async function () {
  var stored = { access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  store.sitedna_session = stored;
  globalThis.fetch = function () { return Promise.reject(new TypeError('Failed to fetch')); };
  var s = await SiteAuth.getSession();
  assert.deepStrictEqual(s, stored);
  assert.deepStrictEqual(store.sitedna_session, stored);
});

test('signInWithGoogle rejects with friendly message when window is closed', async function () {
  globalThis.chrome.identity = {
    getRedirectURL: function () { return 'https://x.chromiumapp.org/'; },
    launchWebAuthFlow: function () { return Promise.reject(new Error('The user did not approve access.')); }
  };
  await assert.rejects(SiteAuth.signInWithGoogle(), { message: 'Google sign-in was cancelled.' });
});

test('verifyRecoveryCode posts recovery type and stores session', async function () {
  var seen;
  globalThis.fetch = function (url, opts) {
    seen = { url: url, body: JSON.parse(opts.body), method: opts.method };
    return jsonResponse(200, {
      access_token: 'rec', refresh_token: 'rr', expires_in: 3600,
      user: { id: 'u', email: 'e@x.com', user_metadata: {} }
    });
  };
  var s = await SiteAuth.verifyRecoveryCode('e@x.com', '123456');
  assert.ok(seen.url.indexOf('/auth/v1/verify') !== -1);
  assert.strictEqual(seen.method, 'POST');
  assert.deepStrictEqual(seen.body, { type: 'recovery', email: 'e@x.com', token: '123456' });
  assert.strictEqual(s.access_token, 'rec');
  assert.strictEqual(store.sitedna_session.access_token, 'rec');
});

test('updatePassword PUTs /auth/v1/user with stored bearer token', async function () {
  store.sitedna_session = { access_token: 'tok', refresh_token: 'r', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'u' } };
  var seen;
  globalThis.fetch = function (url, opts) {
    seen = { url: url, opts: opts };
    return jsonResponse(200, { id: 'u' });
  };
  var r = await SiteAuth.updatePassword('newpass1');
  assert.strictEqual(r, true);
  assert.ok(seen.url.indexOf('/auth/v1/user') !== -1);
  assert.strictEqual(seen.opts.method, 'PUT');
  assert.strictEqual(seen.opts.headers['Authorization'], 'Bearer tok');
  assert.deepStrictEqual(JSON.parse(seen.opts.body), { password: 'newpass1' });
});

test('updatePassword rejects without a session', async function () {
  await assert.rejects(SiteAuth.updatePassword('newpass1'), { message: 'Please sign in again.' });
});

test('signOut refreshes an expired session before logout and clears storage', async function () {
  store.sitedna_session = { access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u' } };
  var calls = [];
  globalThis.fetch = function (url, opts) {
    calls.push({ url: url, auth: opts.headers['Authorization'] });
    if (url.indexOf('grant_type=refresh_token') !== -1) {
      return jsonResponse(200, { access_token: 'new', refresh_token: 'r2', expires_in: 3600, user: { id: 'u' } });
    }
    return jsonResponse(204, {});
  };
  await SiteAuth.signOut();
  assert.ok(calls[0].url.indexOf('grant_type=refresh_token') !== -1);
  assert.ok(calls[1].url.indexOf('/logout') !== -1);
  assert.strictEqual(calls[1].auth, 'Bearer new');
  assert.ok(!('sitedna_session' in store));
});

test('codeChallengeFor is the base64url SHA-256 of the verifier (S256)', async function () {
  var v = 'dBjftJeZ4CVP-mB92K9uhvSdHjDgkyrIbgZoEwRpKH0';
  var expected = require('node:crypto').createHash('sha256').update(v).digest('base64url');
  assert.strictEqual(await SiteAuth.codeChallengeFor(v), expected);
});

test('createCodeVerifier returns a 43-character URL-safe string', function () {
  var v = SiteAuth.createCodeVerifier();
  assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.notStrictEqual(v, SiteAuth.createCodeVerifier());
});

test('parseAuthRedirect reads the PKCE code from the query', function () {
  var r = SiteAuth.parseAuthRedirect('https://x.chromiumapp.org/?code=abc123');
  assert.strictEqual(r.code, 'abc123');
});

test('signInWithGoogle uses PKCE and exchanges the code for a session', async function () {
  var authUrl = null;
  globalThis.chrome.identity = {
    getRedirectURL: function () { return 'https://x.chromiumapp.org/'; },
    launchWebAuthFlow: function (opts) { authUrl = opts.url; return Promise.resolve('https://x.chromiumapp.org/?code=the-code'); }
  };
  var calls = [];
  globalThis.fetch = function (url, opts) {
    calls.push({ url: url, body: JSON.parse(opts.body || 'null') });
    return jsonResponse(200, { access_token: 'A', refresh_token: 'R', expires_in: 3600, user: { id: 'u', email: 'e@x.com' } });
  };
  var session = await SiteAuth.signInWithGoogle();
  assert.match(authUrl, /code_challenge=[A-Za-z0-9_-]{43}&code_challenge_method=s256$/);
  assert.doesNotMatch(authUrl, /access_token/);
  assert.strictEqual(calls[0].url, 'https://test.supabase.co/auth/v1/token?grant_type=pkce');
  assert.strictEqual(calls[0].body.auth_code, 'the-code');
  var challenge = decodeURIComponent(authUrl.match(/code_challenge=([^&]+)/)[1]);
  assert.strictEqual(await SiteAuth.codeChallengeFor(calls[0].body.code_verifier), challenge);
  assert.strictEqual(session.access_token, 'A');
  assert.strictEqual(store.sitedna_session.refresh_token, 'R');
});

test('signInWithGoogle rejects tokens in the URL fragment (implicit flow)', async function () {
  globalThis.chrome.identity = {
    getRedirectURL: function () { return 'https://x.chromiumapp.org/'; },
    launchWebAuthFlow: function () { return Promise.resolve('https://x.chromiumapp.org/#access_token=a&refresh_token=r'); }
  };
  await assert.rejects(SiteAuth.signInWithGoogle(), { message: 'Google sign-in failed. Please try again.' });
});

test('signInWithGoogle explains when the browser has no identity API', async function () {
  delete globalThis.chrome.identity;
  await assert.rejects(SiteAuth.signInWithGoogle(), /not available in this browser/);
});

test('signUp explains an address Supabase cannot email', async function () {
  globalThis.fetch = function () { return jsonResponse(400, { error_code: 'email_address_not_authorized', msg: 'Email address "a@b.com" cannot be used as it is not authorized' }); };
  await assert.rejects(SiteAuth.signUp('a@b.com', 'password1'), /couldn't send a confirmation email/);
});

test('signUp reports an already-registered email (no identities returned)', async function () {
  globalThis.fetch = function () { return jsonResponse(200, { id: 'u', email: 'a@b.com', identities: [] }); };
  await assert.rejects(SiteAuth.signUp('a@b.com', 'password1'), /already exists/);
});

test('signUp asks for confirmation when no session comes back', async function () {
  globalThis.fetch = function () { return jsonResponse(200, { id: 'u', email: 'a@b.com', identities: [{ id: 'i' }] }); };
  var r = await SiteAuth.signUp('a@b.com', 'password1');
  assert.strictEqual(r.needsConfirmation, true);
});

test('signInWithPassword explains an unconfirmed email', async function () {
  globalThis.fetch = function () { return jsonResponse(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' }); };
  await assert.rejects(SiteAuth.signInWithPassword('a@b.com', 'password1'), /confirm your email first/);
});

test('Opera: no getRedirectURL, redirect built from the extension ID', async function () {
  var authUrl = null;
  globalThis.chrome.runtime = { id: 'abcdefghijklmnopabcdefghijklmnop' };
  globalThis.chrome.identity = {
    launchWebAuthFlow: function (o) { authUrl = o.url; return Promise.resolve('https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/?code=x'); }
  };
  globalThis.fetch = function () { return jsonResponse(200, { access_token: 'A', refresh_token: 'R', expires_in: 3600, user: { id: 'u', email: 'e@x.com' } }); };
  await SiteAuth.signInWithGoogle();
  assert.strictEqual(decodeURIComponent(authUrl.match(/redirect_to=([^&]+)/)[1]), 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/');
});
