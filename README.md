# MailForge — mail.me.in Email Service

Self-hosted email service built for the mail.me.in assignment. Users get
their own address (shravan@mail.me.in), can send/receive mail through
webmail, and can create their own account through a signup page. Runs on
open-source tools only, nothing paid.

## Tech stack

Mail server: Postfix (SMTP), Dovecot (IMAP), Rspamd (spam filtering), ClamAV
(antivirus), Fail2ban (blocks repeated failed logins). All packaged together
via docker-mailserver instead of configuring each one by hand.

Webmail: Roundcube.

Signup service: Node.js + Express backend, plain HTML/CSS/JS frontend, no
frameworks.

Reverse proxy / SSL: Caddy, using Let's Encrypt in production.

## Running it

Requirements: Docker Desktop.

```bash
docker compose up -d
```

This starts four containers: `mailserver`, `webmail`, `signup`, `caddy`.

Give the mail server a minute to finish initializing on first run, then
check everything is healthy:

```bash
docker ps
```

`mailserver` should show `(healthy)`.

## Creating accounts

Either through the CLI:
```bash
docker exec mailserver setup email add username@mail.me.in yourpassword
```

Or through the signup page at `http://localhost:3000`, which does the same
thing with validation and rate-limiting on top.

## Using it

- Webmail: `http://localhost:8080`
- Any email client: IMAP on `mailserver:993` (SSL), SMTP on `mailserver:587`

Login with the full email address (`username@mail.me.in`), not just the
username.

## Multiple domains

The signup page's domain list is controlled by `ALLOWED_DOMAINS` in
`docker-compose.yml`:
```yaml
environment:
  - ALLOWED_DOMAINS=mail.me.in,srptraders.co.in
```
Any domain in that list works immediately — no code changes needed. New
accounts can be created under any of them, from the CLI or the signup page.

## Going to production

This setup runs locally right now, which is fine for demonstrating that the
system works end-to-end, but a real deployment needs:

1. A VPS with a static public IP (ports 25, 465, 587, 993, 80, 443 open)
2. DNS records for the domain — MX, PTR, SPF, DKIM, DMARC
3. `SSL_TYPE=letsencrypt` in `mailserver.env` instead of `self-signed`
   (Let's Encrypt needs a publicly reachable server to issue a certificate)

The DNS records and what each one protects against are covered in
`DOCUMENTATION.md`, along with the reasoning behind the rest of this setup.

## Files

- `docker-compose.yml` — the whole stack
- `mailserver.env` — mail server config
- `Caddyfile` — reverse proxy / SSL config
- `config/postfix-main.cf` — Postfix override, see DOCUMENTATION.md for why
- `signup-service/` — the self-signup web app (server.js, package.json, Dockerfile, public/index.html)
- `manage-users.sh` — CLI shortcut for account management
- `DOCUMENTATION.md` — design decisions and debugging notes
- `DEPLOYMENT.md` — steps to move this to a real server