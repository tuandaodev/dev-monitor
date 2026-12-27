<h1><img src="public/logo.svg" alt="" width="32" height="32"> Dev Monitor</h1>

Self-hosted uptime checks with Telegram alerts, plus a notification proxy: your scripts send messages with an API key and never see the bot token. It runs on your own Cloudflare account as one Worker with a D1 database.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tuandaodev/dev-monitor)

![Dev Monitor with a monitor's 7-day history open](docs/screenshot.jpg)

## Features

- **Uptime checks** every 1 to 1,440 minutes: expected status codes, an optional keyword, a timeout.
- **Telegram alerts** after N failures in a row, and once more on recovery.
- **7 days of history** per monitor: pass rate by hour and every failure.
- **Notification proxy**: `POST /api/send` with an API key that only reaches the channels you allow.
- **No build step**: a TypeScript Worker and a plain JavaScript admin page.

## Deploy

### One click

1. Click **Deploy to Cloudflare** above. Cloudflare copies this repository to your GitHub or GitLab account, creates the D1 database and deploys the Worker.
2. **Open the new URL straight away and create the admin account.** Until it exists, anyone who opens the URL can create it. Afterwards that form is closed for good.
3. In **Channels**, add a Telegram bot ([create one with @BotFather](https://core.telegram.org/bots#how-do-i-create-a-bot)) and a chat ID, then press **Send test**.
4. In **Monitors**, add the URLs to check.

### From the command line

You need Node.js 22.19 or later and a Cloudflare account.

```sh
git clone https://github.com/tuandaodev/dev-monitor.git
cd dev-monitor
npm install
npx wrangler login
npx wrangler d1 create dev-monitor   # once; if it offers to edit wrangler.jsonc, answer no
npm run deploy                       # checks types, applies migrations, deploys
```

Then follow steps 2 to 4 above. To update later, pull the changes and run `npm run deploy` again.

## Send a message

Create a key in **API keys**, then:

```sh
curl -X POST https://<your-worker>/api/send \
  -H "X-API-Key: <key>" -H "Content-Type: application/json" \
  -d '{"channel":"ops-telegram","title":"Deploy","text":"Build #42 succeeded"}'
```

| Field | |
|---|---|
| `text` | Required, up to 3,800 characters. |
| `title` | Optional, shown in bold. |
| `channel` | The channel's name. May be left out when the key is allowed exactly one channel. |

| Status | Meaning |
|---|---|
| `200` | Delivered: `{"ok":true,"channel":"ops-telegram"}` |
| `400` | Invalid body |
| `401` | Missing or unknown key |
| `403` | The key may not use this channel |
| `429` | Rate limited |
| `502` | Telegram refused the message; the error names the channel, never the token |

Limits are 20 requests a minute per key and 60 per IP address, wrong keys included. Change them under `ratelimits` in `wrangler.jsonc` and redeploy. Cloudflare counts per location and approximately, so a caller spread over several regions can get more through. Uptime alerts are not limited.

## How checks work

A Cron Trigger runs every minute and checks each enabled monitor whose interval has passed. A check fails on an unexpected status, a missing keyword (not for `HEAD`), a timeout or a connection error. Redirects are followed.

Below "Alert after N failures" a failing monitor shows as Degraded. When it reaches N it shows as Down and sends one 🔴 alert; the next passing check sends one 🟢 message.

Each check writes about 3 D1 rows, so one monitor checked every minute uses about 4,300 row writes a day. Compare that with the [D1 limits of your plan](https://developers.cloudflare.com/d1/platform/pricing/).

## Security

- Bot tokens are stored as plain text in your D1 database, so anyone with access to that database can read them. No endpoint returns them; the page shows only the last 4 characters.
- API keys are stored as SHA-256 hashes. The full key is shown once, when created or rotated.
- There is one admin account. Its password is stored as PBKDF2-SHA256 (100,000 iterations, random salt), and 5 wrong passwords lock sign-in for 15 minutes.
- Sessions use an HttpOnly, Secure, SameSite=Strict cookie valid for 7 days. Cross-site writes are refused.

Forgot the password? Run this, then open the site at once and create the account again:

```sh
npx wrangler d1 execute DB --remote --command "DELETE FROM admins; DELETE FROM sessions"
```

## Development

```sh
npm install
npm run dev         # http://localhost:8787, with a local database
npm run typecheck   # regenerates the binding types, then runs tsc
npm test            # starts its own server and throwaway database; needs internet access to reach Telegram
```

Cron does not fire by itself locally. Trigger it with `curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"`.

| Path | |
|---|---|
| `src/worker.ts` | Entry point: routes and the cron handler |
| `src/monitors.ts` | Checks and alerts |
| `src/send.ts` | `POST /api/send` |
| `src/admin.ts`, `src/auth.ts` | Admin API and sign-in |
| `src/telegram.ts` | Telegram delivery |
| `public/js/` | Admin page (ES modules) |
| `public/ds/` | Components and design tokens |
| `migrations/` | D1 schema |

To add a channel type such as Slack or Discord, write a sender next to `sendTelegram` and branch on `channels.type`.

Issues and pull requests are welcome. Please run `npm run typecheck` and `npm test` first.

## License

[MIT](LICENSE). React in `public/vendor/` is also under the [MIT license](public/vendor/LICENSE).
