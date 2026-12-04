# Inoventra AI — Personal AI Portal

A fast, mobile-first AI chat portal powered by your own OpenAI API key. Type a prompt, press **Generate**, and get a streamed, well-formatted answer. Built with Next.js (App Router), React, TypeScript, Tailwind CSS, Lucide icons and the official OpenAI SDK (Responses API).

## Database (keeps users safe across redeploys)

Many hosts replace the app folder on every deploy, which erases file-based data. Set **`DATABASE_URL`** to a **MySQL/MariaDB** or **PostgreSQL** database and everything persistent moves there: users, logins and device sessions, the admin-saved API key and default model, monthly token usage, generated images and uploaded files.

**Using the MySQL database included with your hosting (e.g. Hostinger hPanel → Databases → MySQL Databases):**
1. Create a database and a database user (note the database name, user, password and host shown in the panel).
2. Set `DATABASE_URL=mysql://DB_USER:DB_PASSWORD@DB_HOST:3306/DB_NAME` in the app's environment variables and redeploy.
   If the app can't connect, allow remote access for that database in the panel (e.g. **Remote MySQL** → any host).
3. Admin portal → **Data storage** should say **Database connected (MySQL)**.

**Or a free PostgreSQL database with Supabase:**
1. Create a free account at supabase.com → **New project** (pick a strong database password and a region near your users).
2. Open **Project Settings → Database → Connection string → URI**. Copy it and replace `[YOUR-PASSWORD]` with the database password.
   Prefer the **Session pooler** string (port 5432) if your host doesn't support IPv6.
3. In your hosting panel add `DATABASE_URL=<that URI>` and redeploy.
4. Admin portal → **Data storage** should say **Database connected**.

Notes:
- Tables are created automatically on first start. If the server still has data files (`DATA_DIR`), they're copied into the empty database once.
- TLS is used automatically for remote databases. `DATABASE_SSL=off` disables it; `DATABASE_SSL=verify` enforces certificate checks.
- Images and uploads are stored in the database too. Supabase's free plan includes 500 MB, so keep an eye on the size shown in **Data storage**.
- Chat history itself stays in each person's browser (unchanged).
- Without `DATABASE_URL` the app falls back to files in `DATA_DIR`, which is fine on your own computer.

## Admin & users

**API connection (Admin portal → API connection, or Settings → API):**
- Paste your OpenAI key and press **Save & verify**. It's checked with OpenAI before it's saved, so a wrong key is rejected, and no restart is needed.
- The key is stored only on the server in `data/settings.json` (file mode 600). Browsers only ever see a masked form like `sk-proj…abcd`.
- From the same place you can change, test or remove the key, and pick the **default model** that all users get.
- A key saved in the portal overrides `OPENAI_API_KEY` from `.env.local`. Remove it to fall back to the file.

- **Admin:** sign in with `ADMIN_USERNAME` (default `admin`) and `ADMIN_PASSWORD`. You get the full portal plus **Manage users** in the sidebar (`/admin`), where you can:
  - add users (a password is generated for you, with a "Copy login details" button)
  - reset a user's password
  - disable or enable a user
  - delete a user
- **Users:** sign in at `/login` with the username and password you gave them. They get the same clean layout as the admin: a sidebar with New chat, Search, Saved and Recents (their own chat history), a profile menu with theme and sign-out, and a personal greeting ("How can I help, Ali?"). Answers have a Copy button. Each user's history is stored separately in their own browser.
- **Server-enforced restrictions for users:**
  - They can't choose models, change system instructions, open Settings / API connection, or open the Admin portal.
  - They always use `OPENAI_MODEL` and the default instructions, even if they call the API directly.
  - Each user has their own rate limit.
- **One device per user:** a user can be signed in on only one device (PC or phone) at a time. A sign-in from a second device is refused with "already signed in on another device (Chrome on Windows)". To switch, the user signs out on the first device, or the admin presses **Sign out device** in the Admin portal. Signing in again on the same device, password resets, disabling and the 30-day expiry all work as expected. The admin can use several devices.
- **Instant lockout:** disabling, deleting or resetting a user's password signs them out right away.
- **Token usage:** Admin portal → **Token usage** shows each user's requests, input tokens, output tokens and total for any month. Counts come from OpenAI's usage data; answers stopped mid-way are estimated at about 4 characters per token. Months reset on the 1st (UTC). Data is stored in `data/usage.json`.
- **Monthly limits:** set a per-user token limit with the ✎ button in Token usage. Once a user reaches it, they're blocked until next month or until you raise it. The admin is never limited. The limit is checked before each request, so the last answer can go slightly over.
- **Storage:** accounts are saved in `data/users.json`, with passwords hashed using scrypt. This needs a writable disk (your computer, a VPS, or Railway/Render/Fly with a volume), so it won't work on Vercel. Back up the `data/` folder.

## The + menu (tools & attachments)

Press **+** in the prompt box:

| Item | What it does |
| --- | --- |
| **Add photos & files** | Attach photos (PNG, JPG, WebP, GIF), PDFs and text/code files (txt, md, csv, json, py, js, …). Up to 10 per message. Drag & drop and paste also work. Large photos are shrunk in the browser before upload. |
| **Add from library** | Re-attach images you created or uploaded earlier. |
| **Create image** | Generate a picture (see below). |
| **Web search** | The model searches the web (`web_search` tool) and lists its **Sources** under the answer. |
| **Deep research** | Web search (high context) + extended thinking + research instructions: a detailed report with cited sources. Takes longer. |
| **Sketch** | Draw on a canvas (colors, brush sizes, eraser, undo) and attach it as an image. |
| **Thinking** | Higher reasoning effort for harder questions; a collapsible **Thought process** summary is shown. |
| **OpenAI Platform** | Admin only: opens platform.openai.com for API keys, billing and usage. |

Files are stored in `DATA_DIR/uploads`. Only the uploader (and the admin) can open them, and the server checks file contents (not just the name) before accepting them. Attachments stay in the conversation's context for follow-up questions. Web search calls are billed by OpenAI per search, in addition to tokens.

## Image generation

- Press the **image button** (picture icon) in the prompt box, pick **Square, Landscape or Portrait**, describe the picture and send. Requests like "create an image of…", "draw…", "make a logo for…" or "tasveer banao" are also detected automatically.
- You don't have to use the button: the chat model has a `generate_image` tool and calls it whenever someone asks for a picture in any wording, spelling or language ("cat picture", "genarate picture", "ek banner ki tasveer"), including follow-ups in the same chat. It won't draw ASCII art instead.
- Uses `OPENAI_IMAGE_MODEL` (default `gpt-image-2`). Set `IMAGE_GENERATION=off` to turn it off for everyone.
- Images are saved on the server in `DATA_DIR/images` (WebP). Only the person who made an image, and the admin, can open it. Each image has a **Download** button.
- Image tokens count toward monthly usage and per-user limits. Image requests are limited to 6 per minute per user.

## Features

- **Streaming answers:** text appears word by word, and you can stop at any time (Esc or the ■ button).
- **Rich formatting:** Markdown, headings, lists, tables, syntax-highlighted code blocks with copy buttons, LaTeX math (KaTeX) and links.
- **Response actions:** copy, regenerate, continue, edit a previous prompt (re-runs from that point) and start a new chat.
- **Conversation history:** chats are saved automatically. You can rename, delete, search (titles and message text), star them as "Saved" and export them as JSON.
- **Settings:**
  - Model picker, loaded from your account or a server allow-list.
  - System instructions, temperature, max output tokens and a streaming on/off switch.
  - Live **API connection test**.
  - Light, dark or system theme.
- **Responsive layout:**
  - Phones get a drawer sidebar, 44px touch targets and a prompt box that stays above the on-screen keyboard.
  - Tablets get a drawer and comfortable spacing.
  - Desktops get a collapsible sidebar with an icon rail and keyboard shortcuts.
- **PWA:** installable, with a standalone window, app icons and an offline page. AI answers still need an internet connection.
- **Security:**
  - The API key never leaves the server.
  - Requests are validated with zod and rate-limited per IP.
  - API routes are same-origin only.
  - An optional password gate uses a signed HttpOnly cookie.
  - CSP and other security headers are set, and errors are sanitized before they reach the browser.

## Quick start

Requirements: **Node.js 20.9+** (tested on Node 24).

```bash
# 1. Install dependencies
npm install

# 2. Configure your key
cp .env.example .env.local
#    then open .env.local and set OPENAI_API_KEY=sk-...

# 3. Run
npm run dev          # development → http://localhost:3000
# or
npm run build && npm start   # production
```

Open the portal, type a question and press **Generate**. Then go to **Settings → API → Test API connection** to confirm your key works.

> **Try it on your phone:** run `npm run dev -- -H 0.0.0.0`, then open `http://<your-computer-ip>:3000` on a phone on the same Wi-Fi.

## Environment variables

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `OPENAI_API_KEY` | | | Your OpenAI secret key, server-side only. Optional: you can add the key from the Admin portal instead. |
| `OPENAI_MODEL` | | `gpt-5.5` | Default model. The admin can override it in the Admin portal. |
| `OPENAI_ALLOWED_MODELS` | | *(any)* | Comma-separated allow-list. When set, only these models can be used, which protects your bill. When empty, every chat model your key can access is listed. |
| `OPENAI_BASE_URL` | | | Custom OpenAI-compatible endpoint (proxy/gateway). |
| `OPENAI_TIMEOUT_MS` | | `120000` | Timeout for one generation. |
| `ADMIN_USERNAME` | | `admin` | Admin login name. |
| `ADMIN_PASSWORD` | required for users | | Turns on sign-in. The admin gets the full portal and can add users. When empty, there's no sign-in and the portal runs open in admin mode, which is only safe on your own computer. |
| `SESSION_SECRET` | recommended | derived | Secret for signing login cookies. Generate one with `openssl rand -base64 32`. Changing it signs everyone out. |
| `DATABASE_URL` | recommended when hosted | | MySQL (`mysql://…`) or PostgreSQL (`postgresql://…`) connection string. Stores users, logins, settings, usage, images and uploads so redeploys never lose them. |
| `DATA_DIR` | | `./data` | Folder where `users.json` and `settings.json` (which holds the API key) are stored. Keep it private and back it up. |
| `ALLOW_HTTP_COOKIES` | | | Set to `1` only if you run `npm start` without HTTPS (e.g. on a LAN). Otherwise browsers won't keep the login cookie. |
| `RATE_LIMIT_PER_MINUTE` | | `20` | Max generation requests per IP per minute. |

Never prefix the key with `NEXT_PUBLIC_`, because that would expose it to the browser.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Send | Enter (Ctrl/⌘ + Enter also works) |
| New line | Shift + Enter |
| New chat | Ctrl/⌘ + Shift + O |
| Search chats | Ctrl/⌘ + K |
| Toggle sidebar | Ctrl/⌘ + B |
| Settings | Ctrl/⌘ + , |
| Focus prompt | / |
| Stop generating | Esc |

On touch keyboards Enter inserts a new line, so tap the send button to send.

## Deployment

### Vercel (single admin only: user accounts need a writable disk, so use a Node server for multiple users)
1. Push this folder to a GitHub repository.
2. Import it at vercel.com → **New Project**.
3. Add the environment variables, at minimum `OPENAI_API_KEY`, plus `ADMIN_PASSWORD` and `SESSION_SECRET` if the URL is public.
4. Deploy. Streaming works out of the box, and `maxDuration` is set to 300s on the chat route. Your plan's function limits apply.

### Shared hosting with an older Linux (e.g. Hostinger, cPanel)
Builds use Webpack (`npm run build` → `next build --webpack`) and the config is plain JavaScript (`next.config.mjs`). If the host's Linux is too old for Next.js's native compiler (an error like `GLIBC_2.29 not found`), Next.js automatically falls back to the bundled WebAssembly compiler (`@next/swc-wasm-nodejs`), so the build still works, just a little slower. Use Node.js 20 or newer.

### Any Node server (VPS, Railway, Render, Fly.io)
```bash
npm ci
npm run build
PORT=3000 npm start
```
Put it behind HTTPS (e.g. Caddy or Nginx). For Nginx, disable response buffering for `/api/chat` so streaming isn't delayed. The route already sends `X-Accel-Buffering: no`.

### Before going public
- Set `ADMIN_PASSWORD` and `SESSION_SECRET`. Without them, anyone with the URL can spend your API credit.
- Consider `OPENAI_ALLOWED_MODELS` to block expensive models.
- Set a monthly budget limit in your OpenAI dashboard.

## Project structure

```
app/
  api/chat/route.ts        Streaming chat endpoint (OpenAI Responses API → NDJSON)
  api/health/route.ts      GET: safe config status · POST: live connection test
  api/models/route.ts      Lists chat models available to your key / allow-list
  api/auth/route.ts        Password sign-in / sign-out (optional)
  login/page.tsx           Sign-in page (username + password; admin or user)
  icons/[variant]/route.tsx, icon.tsx, apple-icon.tsx, manifest.ts   PWA assets
  layout.tsx, page.tsx, globals.css
components/                ChatApp (state & logic), Sidebar, Composer, MessageList,
                           Message, Markdown, SettingsDialog, HelpDialog, Modal, Toast…
hooks/                     useMediaQuery, useVisualViewport (mobile keyboard handling)
lib/                       types, storage (localStorage), stream client, utils
lib/server/                config, OpenAI client, validation, rate limit, session, errors
proxy.ts                   Redirects pages to /login when the password gate is on
public/sw.js, offline.html Service worker & offline fallback
```

## How it works

1. The browser POSTs the conversation to `/api/chat`, with your chosen model and settings. The key is never included.
2. The server validates the request, checks the rate limit and calls `openai.responses.create({ stream: true })`.
3. Each `response.output_text.delta` event is forwarded as one JSON line. The client appends the text as it arrives, batching updates for smooth rendering.
4. When the stream finishes, the conversation is saved to `localStorage`.

Reasoning models such as GPT-5.x don't accept `temperature`. The server leaves it out for those models, and retries without it if any model rejects it.

## Notes and limitations

- **History is stored per browser** (localStorage), which fits a personal portal. It doesn't sync across devices. Use **Settings → Chat → Export** to back it up. For multi-device history, add a database such as Supabase or Postgres behind the same `Conversation` type in `lib/types.ts`. That isn't included yet.
- **The rate limiter is in-memory** per server instance. For multi-instance or serverless scale, swap `lib/server/rate-limit.ts` for a shared store such as Upstash Redis.
- **The user store is a JSON file**, which is fine for dozens of users on one server. For hundreds of users or multiple servers, move it to a database.
- **The model list** comes from your account's `/v1/models` endpoint, filtered to chat models. Whether a listed model works also depends on your account's access tier. Use **Test API connection** to check.
