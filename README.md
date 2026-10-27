# Black Knights portal integration

This portal is designed to be added to the **existing Black Knights bot project** without replacing its database or the existing website's visual design.

## What's included
- `public/index.html`: the existing Black Knights website layout, with its original styles preserved and the existing login/signup modal wired to the API.
- `public/dashboard.html` + `public/dashboard.css` + `public/dashboard.js`: responsive member dashboard styled to match the site's black/crimson visual identity.
- `server.js`: Express signup/login/session/dashboard API using the project's existing `../database.js`.

## Install
From the bot project root, put this folder at `portal/` so the paths look like:

```
project-root/
  database.js
  index.js
  portal/
    server.js
    public/
```

Install Express in the existing project if it is not already installed:

```
npm install express
```

Set environment variables in your host's **server/runtime environment** (not in browser JavaScript):

- `PORTAL_SESSION_SECRET`: random secret with at least 32 characters.
- Your existing MongoDB environment variables, as expected by `database.js`.
- `NODE_ENV=production` on production hosts, so session cookies use `Secure`.
- `PORT` if your host requires it.

Start the portal with `node portal/server.js`. Deploy it as a Node/Express web service, or mount the exported Express app into your existing Express server. **A static-only host cannot run the signup API.** The previous `Unexpected token 'T' ... is not valid JSON` message means the browser received an HTML/text page instead of JSON, commonly because `/api/auth/signup` was handled by the static host or a fallback page rather than this Express API. The client now reports that condition clearly instead of showing a JSON parser error.

## Account safety notes
- New web signups create a profile in the existing database and use its normal initial profile defaults.
- A phone number that already has a bot profile is deliberately not claimed by password alone. The user must complete the existing WhatsApp/OTP linking flow first.
- Passwords are hashed with Node's built-in `crypto.scrypt` before storage.
- Use HTTPS in production. Keep secrets in the host environment, never in frontend files.
- This adds web password login; it does not itself implement OTP verification. Existing bot-side linking remains the source of truth for connecting a pre-existing WhatsApp profile.
