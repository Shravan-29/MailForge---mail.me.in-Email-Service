# Deployment Guide — Local to Production

This is what actually needs to happen to take this from running on my
laptop to running on a real server that the internet can reach. Written as
a checklist since most of this is one-time setup, not code changes.

## 1. Get a VPS

Any provider works as long as it gives a static public IP and lets you
open port 25 (some cloud providers block it by default for anti-abuse
reasons and need it unblocked on request — worth checking before buying).

Options I'd consider, roughly cheapest first:
- Hetzner — cheap, reliable, port 25 open by default
- Contabo — similar
- DigitalOcean / Linode — slightly pricier, very well documented
- AWS/GCP/Oracle — usually need port 25 unblocked manually via a support
  request, and often want a card for signup verification even on free
  tiers

Minimum spec for this stack: 2 vCPU, 4GB RAM is comfortable (Rspamd +
ClamAV are the heavier pieces). Ubuntu 22.04/24.04 is the easiest OS to
find setup guides for.

## 2. Point the domain at it

At the domain registrar (wherever `mail.me.in` or `srptraders.co.in` is
registered), add an A record pointing to the server's IP. This needs to
happen before requesting a Let's Encrypt certificate, since Let's Encrypt
verifies domain ownership by actually reaching the server at that address.

## 3. Install Docker on the server

```bash
curl -fsSL https://get.docker.com | sh
```
(Official Docker install script — works on Ubuntu/Debian VPS images.)

## 4. Get the project files onto the server

Simplest way — push this folder to a private GitHub repo, then on the
server:
```bash
git clone <repo-url> mail-me-in
cd mail-me-in
```
Or `scp` the folder directly if you'd rather not use git:
```bash
scp -r mail-me-in root@<server-ip>:/root/
```

## 5. Switch config for production

In `mailserver.env`, change:
```
SSL_TYPE=self-signed
```
to:
```
SSL_TYPE=letsencrypt
```
This only works once the domain's A record actually points at the server
(step 2) — Let's Encrypt needs to reach it to verify.

In `docker-compose.yml`, the `signup` service's port is currently exposed
directly (`3000:3000`). Before this is public, route it through Caddy
instead so it's behind HTTPS and not sitting on a raw port — same pattern
as the webmail service already uses.

## 6. Open firewall ports

```bash
ufw allow 25,80,443,465,587,993/tcp
ufw enable
```

## 7. Start it

```bash
docker compose up -d
```

## 8. DNS records

Once the server is up, add these at the domain's DNS panel (all covered
in more detail in `DOCUMENTATION.md`):

- MX record → mail.me.in, priority 10
- PTR (reverse DNS) → set with the *hosting provider*, not the domain
  registrar — this is usually in the VPS control panel, not GoDaddy/etc.
- SPF, DKIM, DMARC TXT records — DKIM key is generated with
  `docker exec mailserver setup config dkim` after first startup

## 9. Verify before treating it as live

Send a test email to a throwaway address on https://www.mail-tester.com
and check the score. Anything below a near-perfect score usually points
to a missing/wrong DNS record — the tool tells you exactly which one.

## 10. Create real accounts and go slow at first

```bash
docker exec mailserver setup email add name@mail.me.in password
```
For the first couple of weeks, keep volume low and avoid mass sends. A
brand-new domain has no sending history with Gmail/Outlook yet, so they
watch it cautiously regardless of how correctly everything above is
configured — this is what "warming up" a domain means in practice.
