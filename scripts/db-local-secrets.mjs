/**
 * Creates .env.docker.local with random passwords for compose.yaml. Git ignores the file.
 * Never overwrites: the database keeps the passwords it was first started with.
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const file = new URL("../.env.docker.local", import.meta.url);
const secret = (bytes = 32) => randomBytes(bytes).toString("hex");
const appPassword = secret();

try {
  writeFileSync(
    file,
    `# Created by scripts/db-local-secrets.mjs. Keep this file out of git.
# To use your own database instead, delete the COMPOSE_PROFILES line and change MONGODB_URI.
COMPOSE_PROFILES=local-db
MONGO_ROOT_PASSWORD=${secret()}
MONGO_APP_PASSWORD=${appPassword}
MONGO_REPLICA_KEY=${secret(48)}
MONGODB_URI=mongodb://rotary_app:${appPassword}@mongo:27017/?replicaSet=rs0&authSource=rotary_connect_israel
MONGODB_DB_NAME=rotary_connect_israel
APP_SECRET=${secret()}
# Prints one-time codes to the app log instead of emailing them. Never use "local" on a real site.
APP_ENV=local
# Optional: add OPENAI_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY or RESEND_API_KEY.
`,
    { mode: 0o600, flag: "wx" },
  );
  console.log("Created .env.docker.local");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log(".env.docker.local already exists; left unchanged.");
}
