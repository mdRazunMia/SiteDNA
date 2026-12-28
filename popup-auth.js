(function() {
  // Email and password sign-in is hidden for now; Google is the only way in. The code below stays,
  // so turning this back on (and uncommenting the form in popup.html) restores it.
  var EMAIL_SIGN_IN = false;
  var appStarted = false;
  var resetEmail = '';

  function $(id) { return document.getElementById(id); }

  // Adds a listener only when the element exists (the email form may be commented out)
  function on(id, type, fn) {
    var el = $(id);
    if (el) el.addEventListener(type, fn);
  }

  function setMessage(text, isError) {
    var el = $('authMessage');
    el.textContent = text || '';
    el.className = 'auth-message' + (text ? (isError ? ' error' : ' info') : '');
  }

  function setPending(pending) {
    ['googleBtn', 'signInBtn', 'signUpBtn', 'resetBtn'].forEach(function(id) {
      if ($(id)) $(id).disabled = pending;
    });
    var label = document.querySelector('#googleBtn .g-label');
    if (label) label.textContent = pending ? 'Waiting for Google…' : 'Continue with Google';
    ['forgotLink', 'resetBackLink'].forEach(function(id) {
      if ($(id)) $(id).classList.toggle('disabled', pending);
    });
  }

  function showReset(show) {
    if (!$('resetView')) return;
    $('resetView').hidden = !show;
    $('signInControls').hidden = show;
    if (show) {
      $('resetCode').value = '';
      $('resetPassword').value = '';
    }
  }

  function showAuth(message) {
    $('appView').hidden = true;
    $('authView').hidden = false;
    showReset(false);
    setPending(false);
    if (message) {
      setMessage(message, true);
    } else if (!SiteAuth.isConfigured()) {
      setMessage('Design Scanner is not configured yet. Add your Supabase URL and anon key to config.js.', true);
    } else {
      setMessage('');
    }
  }

  function fillBadge(user) {
    var badge = $('userBadge');
    badge.textContent = '';
    var email = (user && user.email) || '';
    if (user && user.avatar_url) {
      var img = document.createElement('img');
      img.className = 'user-avatar';
      img.alt = '';
      img.src = user.avatar_url;
      badge.appendChild(img);
    } else {
      var initial = document.createElement('span');
      initial.className = 'user-avatar user-initial';
      initial.textContent = email ? email.charAt(0).toUpperCase() : '?';
      badge.appendChild(initial);
    }
    var text = document.createElement('span');
    text.className = 'user-email';
    text.textContent = email;
    text.title = email;
    badge.appendChild(text);
    badge.hidden = false;
  }

  // The app is open to everyone; session is null when signed out
  function showApp(session) {
    $('authView').hidden = true;
    $('appView').hidden = false;
    if (session) fillBadge(session.user);
    else $('userBadge').hidden = true;
    $('signOutBtn').hidden = !session;
    $('accountSignInBtn').hidden = !!session;
    if (!appStarted) {
      appStarted = true;
      initApp();
    }
  }

  // Runs an auth request with buttons disabled; onSession handles a returned session.
  function run(promiseFactory, onResult) {
    setMessage('');
    setPending(true);
    var p;
    try { p = promiseFactory(); } catch (e) { p = Promise.reject(e); }
    p.then(function(result) {
      setPending(false);
      onResult(result);
    }, function(err) {
      setPending(false);
      setMessage((err && err.message) || 'Something went wrong. Please try again.', true);
    });
  }

  function credentials() {
    return { email: $('authEmail').value.trim(), password: $('authPassword').value };
  }

  function wire() {
    $('googleBtn').addEventListener('click', function() {
      // The background runs the Google window, because this popup closes when that window opens.
      // The popup reopens when sign-in finishes; if it is still open, the storage listener below
      // switches it to the app.
      setMessage('Finish signing in with Google in the window that just opened.', false);
      setPending(true);
      chrome.runtime.sendMessage({ action: 'auth:google' }, function(res) {
        void chrome.runtime.lastError;
        setPending(false);
        if (res && res.success) {
          setMessage('');
          SiteAuth.getSession().then(function(session) { if (session) showApp(session); });
        } else {
          chrome.storage.local.remove('authError');
          setMessage((res && res.error) || 'Google sign-in failed. Please try again.', true);
        }
      });
    });

    chrome.storage.onChanged.addListener(function(changes, area) {
      if (area !== 'local' || !changes.sitedna_session) return;
      var s = changes.sitedna_session.newValue;
      if (s && s.access_token && $('appView').hidden) showApp(s);
    });

    if (EMAIL_SIGN_IN && $('signInBtn')) {
      $('signInBtn').addEventListener('click', function() {
        var c = credentials();
        if (!c.email || !c.password) { setMessage('Enter your email and password.', true); return; }
        run(function() { return SiteAuth.signInWithPassword(c.email, c.password); }, showApp);
      });

      $('signUpBtn').addEventListener('click', function() {
        var c = credentials();
        if (!c.email || !c.password) { setMessage('Enter your email and password.', true); return; }
        if (c.password.length < 8) { setMessage('Password must be at least 8 characters.', true); return; }
        run(function() { return SiteAuth.signUp(c.email, c.password); }, function(res) {
          if (res && res.needsConfirmation) {
            setMessage('We sent a confirmation link to ' + c.email + '. Open it, then come back here and sign in. Check your spam folder if it doesn\'t arrive.', false);
          } else {
            showApp(res.session);
          }
        });
      });

      $('forgotLink').addEventListener('click', function(e) {
        e.preventDefault();
        if ($('forgotLink').classList.contains('disabled')) return;
        var email = credentials().email;
        if (!email) { setMessage('Enter your email above first.', true); return; }
        run(function() { return SiteAuth.sendPasswordReset(email); }, function() {
          resetEmail = email;
          showReset(true);
          setMessage('');
        });
      });

      $('resetBackLink').addEventListener('click', function(e) {
        e.preventDefault();
        if ($('resetBackLink').classList.contains('disabled')) return;
        showReset(false);
        setMessage('');
      });

      $('resetBtn').addEventListener('click', function() {
        var code = $('resetCode').value.trim();
        var pw = $('resetPassword').value;
        if (!code || !pw) { setMessage('Enter the code and a new password.', true); return; }
        if (pw.length < 8) { setMessage('Password must be at least 8 characters.', true); return; }
        run(function() {
          return SiteAuth.verifyRecoveryCode(resetEmail, code).then(function(session) {
            return SiteAuth.updatePassword(pw).then(function() { return session; });
          });
        }, showApp);
      });

      [$('authEmail'), $('authPassword')].forEach(function(input) {
        input.addEventListener('keydown', function(e) {
          if (e.key === 'Enter') $('signInBtn').click();
        });
      });
    }

    $('accountSignInBtn').addEventListener('click', function() { showAuth(); });
    $('authBackBtn').addEventListener('click', function() { showApp(null); });

    $('signOutBtn').addEventListener('click', function() {
      $('signOutBtn').disabled = true;
      SiteAuth.signOut().then(null, function() {}).then(function() {
        $('signOutBtn').disabled = false;
        if ($('authPassword')) $('authPassword').value = '';
        showApp(null);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', function() {
    wire();
    SignInGate.init({ prompt: function() { showAuth(); } }).catch(function() { return null; }).then(function(session) {
      // With sign-in switched off in config.js, nothing about accounts is shown
      document.querySelector('.sidebar-account').hidden = !SignInGate.required();
      showApp(session);
      if (session || !SignInGate.required()) {
        chrome.storage.local.remove(['authError', 'signInRequested']);
        return;
      }
      // authError: a Google sign-in that failed while the popup was closed.
      // signInRequested: someone tried to copy with one of the tools on the page.
      chrome.storage.local.get(['authError', 'signInRequested']).then(function(r) {
        if (!r.authError && !r.signInRequested) return;
        chrome.storage.local.remove(['authError', 'signInRequested']);
        showAuth(r.authError);
      });
    });
  });
})();
