import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const required = [
  "INSTAGRAM_LOGIN_USERNAME",
  "INSTAGRAM_LOGIN_PASSWORD",
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY"
];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required env var: ${key}`);
  }
}

export const config = {
  port: Number(process.env.PORT || 5000),
  frontendOrigins: String(process.env.FRONTEND_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
  frontendOriginRegex: process.env.FRONTEND_ORIGIN_REGEX || "",
  allowDevTunnelOrigins:
    String(process.env.ALLOW_DEV_TUNNEL_ORIGINS || "true").toLowerCase() === "true",
  instagramLoginUsername: process.env.INSTAGRAM_LOGIN_USERNAME,
  instagramLoginPassword: process.env.INSTAGRAM_LOGIN_PASSWORD,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  playwrightHeadless: String(process.env.PLAYWRIGHT_HEADLESS || "false").toLowerCase() === "true",
  playwrightSlowMo: Number(process.env.PLAYWRIGHT_SLOW_MO || 0),
  sessionStatePath:
    process.env.PLAYWRIGHT_STORAGE_STATE_PATH ||
    path.resolve(__dirname, "../.session/instagram-storage.json"),
  browserProxyServer: process.env.PLAYWRIGHT_PROXY_SERVER || "",
  minDelayMs: Number(process.env.HUMAN_DELAY_MIN_MS || 350),
  maxDelayMs: Number(process.env.HUMAN_DELAY_MAX_MS || 1300)
};
