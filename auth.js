// SiteDNA auth: talks to Supabase Auth REST API; keeps the session in chrome.storage.local.
var SiteAuth = (function () {
  var STORAGE_KEY = 'sitedna_session';
  var NOT_CONFIGURED = 'Design Scanner is not configured yet. Add your Supabase URL and anon key to config.js.';

  function cfg() {
    return (typeof SITEDNA_CONFIG !== 'undefined' && SITEDNA_CONFIG) || {};
  }

  function isConfigured() {
    var c = cfg();
    return !!(c.SUPABASE_URL && c.SUPABASE_ANON_KEY &&
      c.SUPABASE_URL.indexOf('YOUR_') !== 0 && c.SUPABASE_ANON_KEY.indexOf('YOUR_') !== 0);
  }

  function requireConfigured() {
    if (!isConfigured()) throw new Error(NOT_CONFIGURED);
  }

  function nowSec() {
    return Math.floor(Date.now() / 1000);
  }

  function parseAuthRedirect(url) {
    var out = {};
    var hashIdx = url.indexOf('#');
    var hash = hashIdx >= 0 ? url.slice(hashIdx + 1) : '';
    var beforeHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
    var qIdx = beforeHash.indexOf('?');
    var query = qIdx >= 0 ? beforeHash.slice(qIdx + 1) : '';
    var h = new URLSearchParams(hash);
    var q = new URLSearchParams(query);
    if (q.get('code')) out.code = q.get('code');
    if (h.get('access_token')) out.access_token = h.get('access_token');
    if (h.get('refresh_token')) out.refresh_token = h.get('refresh_token');
    var exp = h.get('expires_at');
    if (exp) out.expires_at = Number(exp);
    else if (h.get('expires_in')) out.expires_at = nowSec() + Number(h.get('expires_in'));
    var err = q.get('error_description') || h.get('error_description') ||
      q.get('error') || h.get('error');
    if (err) out.error = err;
    return out;
  }

  function isExpired(session, now, skewSec) {
    if (!session || !session.expires_at) return true;
    var skew = skewSec === undefined ? 60 : skewSec;
    return session.expires_at - skew <= now;
  }

  function normalizeSession(resp, now) {
    var u = resp.user || {};
    var meta = u.user_metadata || {};
    return {
      access_token: resp.access_token,
      refresh_token: resp.refresh_token,
      expires_at: resp.expires_at || (now + (resp.expires_in || 3600)),
      user: {
        id: u.id,
        email: u.email,
        avatar_url: meta.avatar_url || meta.picture || null,
        name: meta.full_name || meta.name || null
      }
    };
  }

  function api(path, body, token, method) {
    requireConfigured();
    var c = cfg();
    var headers = { 'apikey': c.SUPABASE_ANON_KEY, 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    var opts = { method: method || 'POST', headers: headers };
    if (body) opts.body = JSON.stringify(body);
    return fetch(c.SUPABASE_URL + '/auth/v1' + path, opts).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error((data && (data.error_description || data.msg || data.message || data.error)) ||
            'Request failed (' + res.status + ')');
          err.status = res.status;
          err.code = (data && (data.error_code || data.code)) || '';
          throw err;
        }
        return data;
      });
    });
  }

  function saveSession(session) {
    var o = {};
    o[STORAGE_KEY] = session;
    return chrome.storage.local.set(o).then(function () { return session; });
  }

  function loadSession() {
    return chrome.storage.local.get(STORAGE_KEY).then(function (r) {
      return r[STORAGE_KEY] || null;
    });
  }

  function clearSession() {
    return chrome.storage.local.remove(STORAGE_KEY);
  }

  function getSession() {
    return loadSession().then(function (session) {
      if (!session) return null;
      if (!isExpired(session, nowSec())) return session;
      requireConfigured();
      return api('/token?grant_type=refresh_token', { refresh_token: session.refresh_token })
        .then(function (resp) {
          return saveSession(normalizeSession(resp, nowSec()));
        }, function (err) {
          // Only an auth failure invalidates the session; network errors and 5xx keep it (offline use).
          if (err && (err.status === 400 || err.status === 401 || err.status === 403)) {
            return clearSession().then(function () { return null; });
          }
          return session;
        });
    });
  }

  // Supabase error codes and messages -> what the person should do next
  function friendlyError(err) {
    var code = String((err && err.code) || '');
    var msg = String((err && err.message) || '');
    var map = [
      [/email_address_not_authorized|not authorized/i, 'We couldn\'t send a confirmation email to this address. Please sign in with Google, or try again later.'],
      [/over_email_send_rate_limit|email rate limit|rate limit/i, 'Too many emails were sent just now. Please wait a while and try again, or sign in with Google.'],
      [/user_already_exists|already registered|already exists/i, 'An account with this email already exists. Sign in instead, or use "Forgot password?".'],
      [/email_not_confirmed|not confirmed/i, 'Please confirm your email first: open the link we sent you, then sign in here.'],
      [/invalid_credentials|invalid login credentials/i, 'Wrong email or password.'],
      [/signup_disabled|signups not allowed/i, 'New accounts can\'t be created right now. Please sign in with Google.'],
      [/weak_password/i, msg || 'Please choose a stronger password.'],
      [/email_address_invalid|invalid format|unable to validate email/i, 'Please enter a valid email address.']
    ];
    for (var i = 0; i < map.length; i++) {
      if (map[i][0].test(code) || map[i][0].test(msg)) {
        var e = new Error(map[i][1]);
        e.status = err.status;
        e.code = code;
        return e;
      }
    }
    return err;
  }

  function signInWithPassword(email, password) {
    return api('/token?grant_type=password', { email: email, password: password })
      .then(function (resp) { return saveSession(normalizeSession(resp, nowSec())); })
      .catch(function (err) { throw friendlyError(err); });
  }

  function signUp(email, password) {
    return api('/signup', { email: email, password: password }).catch(function (err) {
      throw friendlyError(err);
    }).then(function (resp) {
      // With email confirmation on, Supabase answers an already-registered address with a user
      // that has no identities (and sends no email) instead of an error.
      var user = resp.user || resp;
      if (!resp.access_token && user && Array.isArray(user.identities) && user.identities.length === 0) {
        throw friendlyError({ code: 'user_already_exists', message: 'already registered' });
      }
      if (!resp.access_token) return { session: null, needsConfirmation: true };
      return saveSession(normalizeSession(resp, nowSec())).then(function (session) {
        return { session: session, needsConfirmation: false };
      });
    });
  }

  function sendPasswordReset(email) {
    return api('/recover', { email: email }).then(function () { return true; });
  }

  function verifyRecoveryCode(email, code) {
    return api('/verify', { type: 'recovery', email: email, token: code })
      .then(function (resp) { return saveSession(normalizeSession(resp, nowSec())); });
  }

  function updatePassword(newPassword) {
    return getSession().then(function (session) {
      if (!session) throw new Error('Please sign in again.');
      return api('/user', { password: newPassword }, session.access_token, 'PUT');
    }).then(function () { return true; });
  }

  // ---- PKCE (RFC 7636) for Google sign-in: the redirect carries a one-time code instead of tokens ----

  function base64Url(bytes) {
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function createCodeVerifier() {
    var bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return base64Url(bytes); // 43 characters
  }

  function codeChallengeFor(verifier) {
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(function (hash) {
      return base64Url(new Uint8Array(hash));
    });
  }

  // Opera has launchWebAuthFlow but no getRedirectURL; the URL format is the same.
  function redirectURL() {
    if (typeof chrome.identity.getRedirectURL === 'function') return chrome.identity.getRedirectURL();
    return 'https://' + chrome.runtime.id + '.chromiumapp.org/';
  }

  function hasWebAuthFlow() {
    return typeof chrome !== 'undefined' && chrome.identity &&
      typeof chrome.identity.launchWebAuthFlow === 'function';
  }

  function signInWithGoogle() {
    var verifier;
    return Promise.resolve().then(function () {
      requireConfigured();
      if (!hasWebAuthFlow()) throw new Error('Google sign-in is not available in this browser. Please use Chrome, Edge, Opera, Brave or Firefox.');
      verifier = createCodeVerifier();
      return codeChallengeFor(verifier);
    }).then(function (challenge) {
      var url = cfg().SUPABASE_URL + '/auth/v1/authorize?provider=google' +
        '&redirect_to=' + encodeURIComponent(redirectURL()) +
        '&code_challenge=' + encodeURIComponent(challenge) +
        '&code_challenge_method=s256';
      return Promise.resolve(chrome.identity.launchWebAuthFlow({ url: url, interactive: true }))
        .catch(function () {
          // The window was closed before Supabase sent it back to this extension. If it showed the
          // website instead, Supabase doesn't allow this extension's redirect URL (see README).
          if (typeof console !== 'undefined') console.warn('Google sign-in did not return. Redirect URL that must be allowed in Supabase: ' + redirectURL());
          throw new Error('Google sign-in was cancelled.');
        });
    }).then(function (redirectUrl) {
      if (!redirectUrl) throw new Error('Google sign-in was cancelled.');
      var tok = parseAuthRedirect(redirectUrl);
      if (tok.error) throw new Error(tok.error);
      if (tok.code) {
        return api('/token?grant_type=pkce', { auth_code: tok.code, code_verifier: verifier })
          .then(function (resp) { return saveSession(normalizeSession(resp, nowSec())); });
      }
      throw new Error('Google sign-in failed. Please try again.');
    });
  }

  function signOut() {
    return loadSession().then(function (session) {
      if (!session || !isConfigured()) return null;
      // Refresh an expired token first so the server can revoke the refresh token.
      var fresh = isExpired(session, nowSec()) ? getSession().catch(function () { return null; }) : Promise.resolve(session);
      return fresh.then(function (s) {
        return s ? api('/logout', null, s.access_token) : null;
      }).catch(function () {});
    }, function () {}).then(clearSession);
  }

  return {
    parseAuthRedirect: parseAuthRedirect,
    isExpired: isExpired,
    normalizeSession: normalizeSession,
    isConfigured: isConfigured,
    getSession: getSession,
    signInWithPassword: signInWithPassword,
    signUp: signUp,
    sendPasswordReset: sendPasswordReset,
    verifyRecoveryCode: verifyRecoveryCode,
    updatePassword: updatePassword,
    signInWithGoogle: signInWithGoogle,
    redirectURL: redirectURL,
    codeChallengeFor: codeChallengeFor,
    createCodeVerifier: createCodeVerifier,
    signOut: signOut
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SiteAuth;
