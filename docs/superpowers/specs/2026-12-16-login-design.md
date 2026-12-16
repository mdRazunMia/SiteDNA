# Login for SiteDNA — Design

## Intent
SiteDNA stays free, but every user must sign in before using it, so we know who our
users are and can contact them (and possibly add paid features later).

## Goals
- Sign-in screen in the popup: "Continue with Google" and email/password
  (sign up, sign in, forgot password).
- Tools stay hidden until signed in; header shows the user's email/avatar and Sign out.
- Session survives browser restarts and refreshes itself silently.
- The screenshot editor refuses to work without a session.

## Non-goals
- Server-side checks per feature. Features keep running locally; login is a gate, not DRM.
- Paid plans, usage limits, profile editing.

## Anti-goals
- Storing passwords anywhere in the extension.
- Pulling scripts from a CDN at runtime (the extension stays self-contained).

## Where login data lives
- **Accounts** (emails, password hashes, Google identities): Supabase Auth (hosted).
- **On the device**: only the Supabase session (access token, refresh token, expiry, basic
  user info) in `chrome.storage.local` under key `sitedna_session`. Sign out deletes it.

## Approaches considered
1. **Supabase Auth** (chosen by the user) — free tier, simple REST API, user dashboard.
2. Firebase Auth — equally capable, heavier SDK, Google-console setup.
3. Own backend — full control, but a server to build, host and secure.

## Decisions
- Talk to Supabase's Auth REST API (`/auth/v1/...`) with `fetch` from a small `auth.js`
  module instead of bundling supabase-js. *(Claude's call: ~200 lines, no new dependency,
  nothing to download.)*
- Google sign-in uses `chrome.identity.launchWebAuthFlow` against
  `/auth/v1/authorize?provider=google`, redirecting to `chrome.identity.getRedirectURL()`.
  Requires the `identity` permission.
- Because the extension is distributed as an unpacked download, `manifest.json` gets a fixed
  `key` so the extension ID — and therefore the Google redirect URL — is the same for every
  user. The matching private key is kept out of git.
- Supabase project URL and public anon key live in `config.js` (safe to ship).
- `popup.js` main logic only starts after the session check passes.
- README and landing page mention that a free account is required.

## Left to the builder
Exact styling of the sign-in screen (match existing popup styles), error wording.
