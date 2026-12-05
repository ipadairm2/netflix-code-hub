# Netflix Family Hub

Self-hosted monochrome web hub (styled after `tori`'s Technical Minimalism) so friends on your shared Netflix account can grab **4-digit sign-in codes** and **Household / Temporary Access verification links** directly — with a live **15-minute countdown** synced to the exact email timestamp.

## How It Works

```
Friend's Browser ──(PIN → HttpOnly Cookie)──▶ Self-Hosted Server (Node/Bun :4060)
                                                       │
                                           (server-side API_SECRET)
                                                       ▼
                                          Google Apps Script Web App
                                                       │
                                             GmailApp.search()
                                                       ▼
                                    Your Gmail (only info@account.netflix.com)
```

- **No Gmail passwords or IMAP credentials** stored anywhere.
- **Password reset & billing emails are strictly ignored** — friends can only see login codes and Household / Temporary Access links.
- **Exact 15-minute expiration** enforced both in Apps Script, on the server, and in the UI.
- **Vietnamese & English** Netflix email parsing + VI/EN UI toggle + Light/Dark monochrome mode.

---

## Step 1: Set Up Google Apps Script (2 minutes)

1. Open [script.google.com](https://script.google.com/) logged into the **Gmail account that receives Netflix emails**.
2. Click **New project**, delete the default `myFunction`, and paste the entire contents of [`apps-script/Code.gs`](apps-script/Code.gs). Save.
3. Click **Project Settings** (gear icon on the left) → **Script Properties** → **Add script property**:
   - **Property:** `API_SECRET`
   - **Value:** any long random secret (e.g. `openssl rand -hex 24`) — you'll put this same value in `.env` as `APPS_SCRIPT_SECRET`.
4. (Optional test) In the editor toolbar, select `testFetch` and click **Run**. Authorize Gmail read permission when prompted. Check **Execution Log** to confirm it runs cleanly.
5. Click **Deploy** → **New deployment** → select type **Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone` *(protected by your `API_SECRET` token, which only your server knows)*
6. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

---

## Step 2: Run Locally (Preview or Live)

```bash
# Preview immediately in Demo Mode (no Gmail setup required yet)
npm start        # or: bun src/server.js
# Open http://localhost:4060 (default PIN: 2468)
```

To connect your real Gmail locally:

```bash
cp .env.example .env
# Edit .env and fill in:
#   ACCESS_PIN=<pin for your friends>
#   SESSION_SECRET=<random string>
#   APPS_SCRIPT_URL=<your Web App URL from Step 1>
#   APPS_SCRIPT_SECRET=<same value as API_SECRET in Apps Script>
npm start
```

---

## Step 3: Deploy to Your VPS (Matches `tori` CI/CD)

### Option A: Hardened Docker + Caddy on `tori-vm` (Recommended)

On your VPS (one-time, as root):

```bash
sudo sh deploy/setup-vps.sh
sudo nano /etc/netflix-code-hub/env
# Set ACCESS_PIN, APPS_SCRIPT_URL, and copy the generated APPS_SCRIPT_SECRET into Apps Script
```

Add [`deploy/Caddyfile.snippet`](deploy/Caddyfile.snippet) to `/etc/caddy/Caddyfile` with your domain (or expose `127.0.0.1:4060` via Cloudflare Tunnel so friends outside your home LAN can reach it without opening firewall ports), then:

```bash
sudo systemctl reload caddy
```

From then on, pushing to `master` / `main` triggers [`.github/workflows/ci-deploy.yml`](.github/workflows/ci-deploy.yml), which runs tests, builds the hardened container image, and deploys atomically with automatic rollback via `/usr/local/bin/netflix-hub-up`.

### Option B: Direct Bun / Node Service on `/home/valinx`

If you prefer running directly without Docker:

```bash
bun src/server.js   # listens on PORT=4060 (reads .env automatically)
```

---

## Tests

```bash
npm test
# or: node --test tests/*.test.js
```
