# DEE TECH PAYS
1. Install Node 20.6+, then run `npm install`
2. Create a sandbox app at developer.safaricom.co.ke and get the key, secret and passkey
3. `cp .env.example .env` and fill it in
4. PUBLIC_URL must be a public HTTPS address (a host or a tunnel), or results never arrive
5. `npm start`, open the site and log in as `admin` with your ADMIN_PASSWORD

Going live: request "Go Live" on Daraja, then change MPESA_BASE to https://api.safaricom.co.ke and use your live credentials. Serve over HTTPS only.

## Local run

`npm install`, fill in `.env`, then `npm run local` (the plain `npm start` expects the variables to already be in the environment).

## Deploying

The app listens on `process.env.PORT` and has a `Dockerfile`, so it runs on Render, Railway, Fly.io and similar hosts.

1. Push this folder (without `.env`, `node_modules`, `payments.json`, which are gitignored) to a Git repository.
2. Create a Web Service from that repo (Docker runtime, or Node with start command `npm start`).
3. Set every variable from `.env.example` in the host's dashboard, with `PUBLIC_URL` set to the service's own HTTPS URL, for example `https://your-service.onrender.com`.
4. Payment history is stored in `payments.json` on the container's disk, which most hosts wipe on redeploy. Keep that in mind for records; move to a database if the history must persist.
