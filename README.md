# Black Knights Account Portal

Adds a signup/login page and a protected `/dashboard` using the existing root `database.js` user records.

## Files
- `server.js` — Express API, signed HttpOnly session cookie, scrypt password hashing, signup/login, IP recording, dashboard API.
- `public/index.html` + `public/auth.js` — signup and login UI.
- `public/dashboard.html` + `public/dashboard.js` — account dashboard.
- `public/style.css` — responsive dark/silver UI.

## Install / run
Run from your existing bot project's root (the directory containing `database.js`):

```bash
npm install express
```

Set environment variables in your hosting provider:

- `PORTAL_SESSION_SECRET` — random secret, at least 32 characters.
- `PORT` — optional; hosting providers usually set this.
- Existing database environment variables required by your current `database.js`.

Then run:

```bash
node portal/server.js
```

Deploy the `portal` directory into your bot repository so `portal/server.js` can load `../database.js`.

## Important account-linking note
The signup endpoint intentionally refuses to set a web password on an existing bot profile, because doing that without proving phone ownership could let someone claim another user's game progress. Existing bot profiles need a verified account-claim/link flow before web credentials are set. The page explains the current `.reg`/OTP linking path, but this portal does not independently verify a WhatsApp OTP because the supplied database API only exposes OTP verification tied to a WhatsApp JID.

## Security / deployment notes
- Use HTTPS in production. The session cookie is marked `Secure` when `NODE_ENV=production`.
- Keep `PORTAL_SESSION_SECRET` private; do not commit `.env` or secrets.
- The app records the socket peer IP. If you deploy behind a reverse proxy, configure trusted proxy handling deliberately before using forwarded IP headers.
- Apply your platform's rate limiting/WAF to `/api/auth/login` and `/api/auth/signup` before public launch.
