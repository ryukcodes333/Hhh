# Black Knights portal integration

This portal is designed to be added to the existing Black Knights bot project without replacing its existing website design or database.

## Required repository structure

Put this folder at the root of the same GitHub repository that contains the bot's existing `database.js`:

```
repository-root/
  database.js
  index.js
  black-knights-portal/
    package.json
    server.js
    public/
      index.html
      style.css
      auth.js
      dashboard.html
      dashboard.css
      dashboard.js
```

## Render setup

Create a **Web Service** connected to that repository and use:

- Root Directory: `black-knights-portal`
- Build Command: `npm install`
- Start Command: `npm start`

The server imports `../database`, so `database.js` must exist at the repository root. If your GitHub repository does not contain that file, this portal cannot connect to the existing bot database until the file is added securely.

## Environment variables

Set these in Render's Environment settings:

- `MONGO_URI`: MongoDB connection string (must be read by the root `database.js`)
- `PORTAL_SESSION_SECRET`: a random secret of at least 32 characters
- `NODE_ENV`: `production`

**Security:** remove any hardcoded MongoDB connection string from `database.js`, read it from `process.env.MONGO_URI`, and rotate the database password if the old connection string was ever committed to a public repository.

## Notes

- This is a Node/Express API, not a static-only site.
- Keep the existing main website on Vercel if desired; configure its API requests to use the Render service URL.
- The server listens on `process.env.PORT` as required by Render.
