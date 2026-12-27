# Deploying Deadshift

## Repository on GitHub

**Canonical repo:** [github.com/saurabhbachhav/deadshift](https://github.com/saurabhbachhav/deadshift)

If Vercel shows **“The repository 'deadshift' couldn't be found”** for `saurabhbachhav/deadshift`, it is usually **not** because the repo is missing (it is public). Check:

1. **Vercel is linked to the right GitHub user** — In Vercel → Account Settings → Git, reconnect GitHub and grant access to **`saurabhbachhav`** (not another account).
2. **GitHub App permissions** — Install/authorize the Vercel GitHub App for the `deadshift` repo (or “All repositories”).
3. **Exact import path** — Use **`saurabhbachhav/deadshift`**, branch **`main`**.

### Push updates from your machine

```bash
cd office-party-game   # or your clone path
git remote -v          # should point at github.com/saurabhbachhav/deadshift.git

gh auth login          # log in as saurabhbachhav if gh push fails
git push origin main
```

If `gh auth status` shows **invalid token**, run `gh auth refresh -h github.com` or `gh auth login`. Do not use one account’s token to create repos under another username.

First-time publish (only if the remote repo does not exist yet):

```bash
gh repo create saurabhbachhav/deadshift --public --source=. --remote=origin --push \
  --description "Browser co-op office horror FPS for squads (Next.js + Three.js)"
```

---

## Why Vercel is the wrong host for the full game

Deadshift is **one Node process** that:

- runs **Next.js** (`next build`)
- serves the app from **`server/index.ts`**
- hosts **WebSocket multiplayer** on **`/ws`** (rooms, zombies, timers)

**Vercel’s default Next.js hosting is serverless.** It does **not** keep a long-lived WebSocket server or in-memory game rooms. `npm start` (custom HTTP + `ws`) is **not** compatible with a standard Vercel import of this repo.

| What | Vercel | Render / Railway / Fly |
|------|--------|-------------------------|
| `next build` static/server components | Partial | Yes (via custom start) |
| Custom `server/index.ts` + `ws` | No | Yes |
| Colleagues join same room online | Needs separate WS host | Yes on one URL |

**If you still want Vercel:** use it only for a **marketing/landing page** (separate small project). Run the **game** on Render, Railway, or Fly and link “Play” to that URL. There is no honest one-click Vercel deploy for full multiplayer in this repo.

---

## Recommended: Render (simplest)

This repo includes **`render.yaml`** (Blueprint).

1. Push `main` to [saurabhbachhav/deadshift](https://github.com/saurabhbachhav/deadshift).
2. Open [Render Dashboard](https://dashboard.render.com/) → **New** → **Blueprint** → connect GitHub → select **`deadshift`**.
3. Deploy. Render sets **`PORT`**; the server reads `process.env.PORT`.

**Play URL:** `https://<your-service>.onrender.com` — share that link with colleagues (no LAN required).

Free tier may sleep when idle; first load can be slow.

### Manual Render (without Blueprint)

- **Environment:** Node
- **Build command:** `npm ci && npm run build`
- **Start command:** `npm start`
- **Health check path:** `/`

---

## Docker (Fly.io, Render Docker, etc.)

```bash
docker build -t deadshift .
docker run -p 3000:3000 -e NODE_ENV=production deadshift
```

**Fly.io (example):**

```bash
fly launch --no-deploy
fly deploy
```

Set internal port to match **`PORT`** (3000 if unset).

---

## LAN play (no cloud)

```bash
npm install
npm run build
npm start
```

Open `http://localhost:3000`, create a room, **Copy link** for others on the same Wi‑Fi.

---

## Environment variables

| Variable | Default | Notes |
|----------|---------|--------|
| `PORT` | `3000` | Set by Render/Fly/Railway |
| `NODE_ENV` | `production` in `npm start` | Required for production build |

No API keys required for core gameplay.