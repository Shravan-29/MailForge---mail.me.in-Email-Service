const express = require("express");
const { execFile } = require("child_process");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// --- Config ---
// Which domains this server is allowed to create accounts for.
// Add/remove domains here as the business grows - any TLD works (.in, .com, .co, .org etc)
const ALLOWED_DOMAINS = (process.env.ALLOWED_DOMAINS || "mail.me.in")
  .split(",")
  .map((d) => d.trim().toLowerCase());

// --- Anti-abuse: rate limit signups so one person can't spam-create accounts ---
const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // max 5 signup attempts per IP per hour
  message: { error: "Too many signup attempts. Try again later." },
});

// --- Validation helpers ---
function isValidUsername(username) {
  // letters, numbers, dots, underscores, hyphens only. 3-32 chars.
  return /^[a-z0-9._-]{3,32}$/i.test(username);
}

function isValidPassword(password) {
  // at least 8 chars, at least one letter and one number
  return password && password.length >= 8 && /[a-zA-Z]/.test(password) && /[0-9]/.test(password);
}

function isValidDomain(domain) {
  return ALLOWED_DOMAINS.includes(domain.toLowerCase());
}

// --- Routes ---

// List which domains are available (frontend uses this to populate dropdown)
app.get("/api/domains", (req, res) => {
  res.json({ domains: ALLOWED_DOMAINS });
});

app.post("/api/signup", signupLimiter, async (req, res) => {
  const { username, password, domain } = req.body || {};

  if (!username || !password || !domain) {
    return res.status(400).json({ error: "username, password, and domain are all required" });
  }
  if (!isValidUsername(username)) {
    return res.status(400).json({ error: "Username must be 3-32 characters: letters, numbers, dots, underscores, hyphens only" });
  }
  if (!isValidDomain(domain)) {
    return res.status(400).json({ error: `Domain not allowed. Choose one of: ${ALLOWED_DOMAINS.join(", ")}` });
  }
  if (!isValidPassword(password)) {
    return res.status(400).json({ error: "Password must be at least 8 characters and include a letter and a number" });
  }

  const email = `${username.toLowerCase()}@${domain.toLowerCase()}`;

  // Check if account already exists
  execFile("docker", ["exec", "mailserver", "setup", "email", "list"], (err, stdout) => {
    if (stdout && stdout.includes(email)) {
      return res.status(409).json({ error: `${email} already exists. Choose a different username.` });
    }

    // Here we Create the account by calling docker-mailserver's setup command
    execFile(
      "docker",
      ["exec", "mailserver", "setup", "email", "add", email, password],
      (err2, stdout2, stderr2) => {
        if (err2) {
          console.error("Account creation failed:", stderr2 || err2.message);
          return res.status(500).json({ error: "Account creation failed. Please try again or contact admin." });
        }
        res.json({ success: true, email, message: `${email} created successfully. You can now log in at the webmail portal.` });
      }
    );
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Signup service running on port ${PORT}`));
