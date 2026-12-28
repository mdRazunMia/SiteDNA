// SiteDNA: Google sign-in inside the screenshot editor and the recorder, so that the screenshot or
// recording stays open. Afterwards, Continue finishes the copy or download: browsers only allow
// some of them right after a click, and the Google window has used up the first one.
var SignInDialog = (function () {
  'use strict';
  var FONT = 'font-family:system-ui,-apple-system,"Segoe UI",sans-serif;';
  var BUTTON = FONT + 'border-radius:8px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;';

  function el(tag, css, text) {
    var n = document.createElement(tag);
    n.style.cssText = css;
    if (text) n.textContent = text;
    return n;
  }

  function open(action) {
    if (document.getElementById('signInDialog')) return;
    var signedIn = false;
    var waiting = false;

    var dialog = el('dialog', FONT + 'box-sizing:border-box;margin:auto;width:380px;max-width:calc(100vw - 32px);padding:24px;border:0;' +
      'border-radius:14px;background:#fff;color:#1e1b4b;box-shadow:0 20px 60px rgba(0,0,0,.4);');
    dialog.id = 'signInDialog';
    dialog.setAttribute('aria-labelledby', 'signInDialogTitle');
    var title = el('h2', 'margin:0 0 8px;font-size:19px;color:#1e1b4b;', 'Sign in to copy and download');
    title.id = 'signInDialogTitle';
    var text = el('p', 'margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;',
      'It’s free with your Google account. Your work stays open here while you sign in.');
    text.setAttribute('role', 'status');
    var row = el('div', 'display:flex;gap:10px;justify-content:flex-end;');
    var cancel = el('button', BUTTON + 'border:1px solid #cbd5e1;background:#fff;color:#334155;', 'Not now');
    var main = el('button', BUTTON + 'border:1px solid #6d28d9;background:#6d28d9;color:#fff;', 'Continue with Google');
    cancel.type = main.type = 'button';
    row.appendChild(cancel);
    row.appendChild(main);
    [title, text, row].forEach(function (n) { dialog.appendChild(n); });

    function say(message, isError) {
      text.textContent = message;
      text.style.color = isError ? '#991b1b' : '#475569';
    }

    main.addEventListener('click', function () {
      if (signedIn) { dialog.close(); action(); return; }
      if (waiting) return;
      waiting = true;
      main.textContent = 'Waiting for Google…';
      say('Finish signing in with Google in the window that just opened.');
      chrome.runtime.sendMessage({ action: 'auth:google' }, function (res) {
        void chrome.runtime.lastError;
        waiting = false;
        if (res && res.success) {
          signedIn = true;
          title.textContent = 'You’re signed in';
          say('Press Continue to finish.');
          main.textContent = 'Continue';
          main.focus();
        } else {
          say((res && res.error) || 'Google sign-in failed. Please try again.', true);
          main.textContent = 'Continue with Google';
        }
      });
    });
    cancel.addEventListener('click', function () { dialog.close(); });
    dialog.addEventListener('close', function () { dialog.remove(); });
    // In the editor, Esc and right-click close the whole window; here Esc only closes the dialog
    ['keydown', 'contextmenu'].forEach(function (type) {
      dialog.addEventListener(type, function (e) { e.stopPropagation(); });
    });

    document.body.appendChild(dialog);
    dialog.showModal();
    main.focus();
  }

  return { open: open };
})();
