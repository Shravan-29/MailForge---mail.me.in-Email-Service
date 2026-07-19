# Documentation — Design Decisions & Debugging Notes

This covers why I built things the way I did, and the real problems I ran
into getting it working on Windows, in case it's useful for whoever picks
this up next.

## Why I didn't build a mail server from scratch

SMTP and IMAP are old protocols with a lot of edge cases, and a hand-rolled
implementation is exactly the kind of thing that looks fine in testing and
then leaks mail or gets the domain blacklisted in production. So I used
Postfix and Dovecot — they run most of the internet's mail already — and
spent my time on the parts that are actually specific to this assignment:
account provisioning, multi-domain support, and the anti-abuse layer.

I used `docker-mailserver` to package Postfix + Dovecot + Rspamd + ClamAV
together instead of configuring each by hand, since getting these to talk
to each other correctly (mail flow, TLS, auth) is most of the work and
this project has already done it and is actively maintained.

## How spam / spoofing / reputation protection actually works here

This was the specific ask in the brief, so here's what each piece does and
why it's there, not just a list of tool names:

Rspamd handles the spam side — it scores every incoming message using
sender history, content signals, and known spam patterns, and
rejects/quarantines anything that scores high enough. Greylisting is also
on, which temporarily rejects mail from senders it hasn't seen before.
Real mail servers retry automatically within a few minutes, spam bots
mostly don't bother, so this filters out a lot of spam before it's even
scanned.

Spoofing protection is three DNS records: SPF says which servers are
allowed to send mail as this domain, DKIM signs outgoing mail
cryptographically so a receiver can verify it wasn't forged, and DMARC
tells receivers what to do when SPF/DKIM fail. Without these, anyone can
send mail that looks like it's from ceo@srptraders.co.in, which is
basically the standard phishing move — probably why the brief called it
out specifically. Not configured in this repo yet since it needs a real
domain with DNS access, but the records needed are below.

IP reputation is less a setting and more ongoing behaviour. A new
IP/domain has no sending history so Gmail/Outlook are cautious about it
regardless of correct config. The signup service rate-limits account
creation (5/hour/IP) so a compromised or malicious account can't get used
to blast mail and tank the domain's reputation before anyone notices.

For account compromise, Fail2ban bans an IP after repeated failed logins
and the signup form enforces minimum password strength. Small things, but
brute-forcing a weak account into an open relay is a common way a domain's
reputation gets destroyed.

## DNS records needed for production

| Type | Host | Value | Purpose |
|---|---|---|---|
| A | mail.me.in | server IP | points domain to server |
| MX | mail.me.in | mail.me.in (priority 10) | tells other servers where to deliver |
| PTR | server IP | mail.me.in | reverse DNS — most servers reject mail without a match |
| TXT | mail.me.in | `v=spf1 mx ~all` | SPF |
| TXT | mail._domainkey.mail.me.in | generated via `setup config dkim` | DKIM |
| TXT | _dmarc.mail.me.in | `v=DMARC1; p=quarantine; rua=mailto:postmaster@mail.me.in` | DMARC |

## The self-signup service

Instead of an admin manually creating every account, `signup-service/` is a
small Express app with a form that validates the username/password/domain
and then runs `docker exec mailserver setup email add ...` under the hood.

The way it talks to Docker is worth flagging: it has the Docker socket
mounted (`/var/run/docker.sock`), which is the simplest way to let it
provision accounts, but it also means anything with access to that
container effectively has root on the host. That's fine for an
internal/demo setup, but I would not expose this port to the public
internet as-is in production — I'd replace it with either a small internal
API running inside the mailserver container (so the signup service never
touches Docker directly), or a queue where a restricted worker processes
account-creation requests.

## Debugging log (Windows / Docker Desktop)

Everything above worked in theory, but getting it actually running on
Windows surfaced a few real problems worth recording:

**1. Docker Desktop wouldn't start — "Virtualization support not
detected"**
Windows had Virtual Machine Platform / WSL enabled, but the CPU-level
virtualization setting was off in BIOS. Enabled Intel VT-x in BIOS, plus
ran `wsl --update --web-download` since the installed WSL version was too
old for the current Docker Desktop build.

**2. `/etc/localtime:ro` volume mount failed**
This is a Linux-only path used for timezone syncing, and it doesn't exist
on Windows. Removed that line from `docker-compose.yml` — not needed for
local testing.

**3. Mailserver stuck in a restart loop — "Cannot find a valid DOMAIN for
letsencrypt"**
I had `SSL_TYPE=letsencrypt` set, but Let's Encrypt can only issue a
certificate to a server it can reach over the public internet, which a
laptop obviously isn't. Switched to `SSL_TYPE=self-signed` for local
testing (documented in `mailserver.env` to switch back once this is on a
real server).

**4. Self-signed mode still crashed — missing cert files**
`SSL_TYPE=self-signed` expects you to supply the actual key/cert files
yourself rather than generating them. Generated a self-signed cert with
OpenSSL (via a throwaway Docker container, so no local OpenSSL install
needed) and pointed the config at it.

**5. Roundcube: "Connection to storage server failed"**
Roundcube was configured to connect to `mail.me.in`, but that hostname
doesn't resolve inside Docker's internal network — only the service name
(`mailserver`, as defined in `docker-compose.yml`) does. Changed
`ROUNDCUBEMAIL_DEFAULT_HOST` and `ROUNDCUBEMAIL_SMTP_SERVER` to
`tls://mailserver`.

**6. Sending mail failed — "451 4.3.0 queue file write error"**
The mail data volumes were bind-mounted to local folders
(`./data/mail-data`, etc.), which on Windows don't reliably carry the Unix
file permissions Postfix expects, so it couldn't write to its queue.
Switched those to native Docker named volumes instead of host folders —
this sidesteps Windows/Linux permission translation entirely, since named
volumes are managed inside Docker's own Linux VM.

**7. Mail accepted but never delivered — "unknown user" bounce**
This one took the longest to track down. The logs showed:
```
warning: do not list domain mail.me.in in BOTH mydestination and virtual_mailbox_domains
...
status=bounced (unknown user: "shravan")
```
Postfix has two separate delivery paths: `mydestination` for real Linux
system accounts, and `virtual_mailbox_domains` for virtual accounts (which
is where `shravan`/`priya` actually live). Because the server's hostname
was also `mail.me.in`, Postfix's default config was pulling it into
`mydestination` automatically, so it kept trying to deliver to a Linux
user named "shravan" that doesn't exist, instead of routing to the virtual
mailbox where the account actually is. I first suspected Amavis (which was
running alongside Rspamd) and disabled it, which didn't fix it — the real
fix was overriding Postfix's `mydestination` directly via
`config/postfix-main.cf`:
```
mydestination = localhost
```
That's what finally got mail routing to the virtual mailboxes correctly,
confirmed by sending a test mail between the two local accounts and seeing
it land in the inbox.

## Roadmap — what's left to get this to a real product

What exists right now proves the core loop works: an account can be
created, and mail can be sent and received between accounts, with spam
filtering and anti-spoofing infrastructure in place. Getting from here to
something a company could actually run on is a few distinct stages:

**Stage 1 — get it live on a real domain**
This is mostly configuration, not new code: a VPS with a static IP, the
DNS records listed above, `SSL_TYPE` switched to `letsencrypt`, and a
domain warm-up period (low volume, watch bounce rate) since a new
domain has no reputation with Gmail/Outlook yet no matter how correctly
SPF/DKIM/DMARC are set up. I'd verify deliverability with mail-tester.com
before treating it as production-ready.

**Stage 2 — harden the signup path**
Right now the signup service reaches the mail server through the Docker
socket, which I already flagged as fine for a demo but not for something
public-facing. Before this is internet-facing, that needs to become either
a small internal API on the mailserver container or a queue with a
restricted worker, so the signup service itself never has host-level
access.

**Stage 3 — admin and operations tooling**
Account management is CLI-only right now. A real deployment needs an admin
view for creating/suspending accounts and setting quotas without SSH
access, plus automated DMARC report parsing so abuse against the domain
surfaces on its own instead of requiring someone to go looking for it.

**Stage 4 — account features users will expect**
Aliases and forwarding rules, two-factor authentication on webmail login,
and a proper backup/restore process for mail data — none of these are
hard individually, but they're the difference between a working demo and
something people trust with real mail.

**Stage 5 — scale considerations**
The current setup is a single mail server handling everything. If this
grows past a small team, the next real decision point is whether to split
storage (so mailbox data isn't tied to one machine) and whether to move
spam/AV scanning to its own service so a volume spike on one domain
doesn't slow down mail for every other domain on the same server.
