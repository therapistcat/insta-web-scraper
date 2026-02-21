import express from "express";
import cors from "cors";
import { config } from "./config.js";
import {
  getTwoLatestSnapshotsWithLists,
  insertSnapshot,
  upsertAccount,
  upsertLoginCredential
} from "./supabase.js";
import { scrapeFollowersAndFollowing, shutdownBrowser } from "./playwrightService.js";

const app = express();

const devTunnelOriginRegex = /^https:\/\/[a-z0-9.-]+\.devtunnels\.ms$/i;
const customOriginRegex = config.frontendOriginRegex
  ? new RegExp(config.frontendOriginRegex, "i")
  : null;
const allowedOrigins = new Set(config.frontendOrigins);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser requests like curl/Postman.
      if (!origin) return callback(null, true);
      if (allowedOrigins.has(origin)) return callback(null, true);
      if (customOriginRegex && customOriginRegex.test(origin)) return callback(null, true);
      if (config.allowDevTunnelOrigins && devTunnelOriginRegex.test(origin)) return callback(null, true);
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    }
  })
);
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/scrape", async (req, res) => {
  const instagramUsername = String(req.body?.instagramUsername || "").trim().toLowerCase();
  if (!instagramUsername) {
    return res.status(400).json({ error: "instagramUsername is required in request body" });
  }

  const instagramLoginUsername = String(req.body?.instagramLoginUsername || "").trim();
  const instagramLoginPassword = String(req.body?.instagramLoginPassword || "");
  const hasCustomUsername = Boolean(instagramLoginUsername);
  const hasCustomPassword = Boolean(instagramLoginPassword);

  if (hasCustomUsername !== hasCustomPassword) {
    return res.status(400).json({
      error: "Provide both instagramLoginUsername and instagramLoginPassword, or provide neither."
    });
  }

  try {
    const account = await upsertAccount(instagramUsername);
    const loginOverride = hasCustomUsername
      ? {
          username: instagramLoginUsername,
          password: instagramLoginPassword
        }
      : null;
    const { followers, following, verification, login } = await scrapeFollowersAndFollowing(
      instagramUsername,
      loginOverride
    );

    let storedCredential = null;
    let credentialStoreWarning = null;
    if (login?.source === "custom" && hasCustomUsername && hasCustomPassword) {
      try {
        storedCredential = await upsertLoginCredential(
          instagramLoginUsername,
          instagramLoginPassword,
          "custom"
        );
      } catch (credentialError) {
        credentialStoreWarning =
          credentialError?.message || "Credential could not be stored in Supabase.";
      }
    }

    const uniqueFollowers = Array.from(new Set(followers));
    const uniqueFollowing = Array.from(new Set(following));
    const snapshot = await insertSnapshot(account.id, uniqueFollowers, uniqueFollowing);

    return res.json({
      account,
      snapshot,
      followers: uniqueFollowers,
      following: uniqueFollowing,
      login,
      credentialStored: Boolean(storedCredential),
      credentialRecord: storedCredential
        ? {
            id: storedCredential.id,
            loginUsername: storedCredential.loginUsername,
            source: storedCredential.source,
            lastUsedAt: storedCredential.lastUsedAt
          }
        : null,
      credentialStoreWarning,
      verification
    });
  } catch (error) {
    return res.status(500).json({
      error: "Scrape failed",
      details: error.message || "Unknown error"
    });
  }
});

function difference(left, right) {
  const rightSet = new Set(right);
  return left.filter((item) => !rightSet.has(item));
}

function intersection(left, right) {
  const rightSet = new Set(right);
  return left.filter((item) => rightSet.has(item));
}

app.get("/compare", async (req, res) => {
  const instagramUsername = String(req.query.instagramUsername || "").trim().toLowerCase();
  if (!instagramUsername) {
    return res.status(400).json({ error: "instagramUsername query param is required" });
  }

  try {
    const snapshotBundle = await getTwoLatestSnapshotsWithLists(instagramUsername);
    if (!snapshotBundle) {
      return res.status(404).json({ error: "Account not found. Scrape first." });
    }

    const latest = snapshotBundle.latest;
    const previous = snapshotBundle.previous;

    if (!latest) {
      return res.status(404).json({ error: "No snapshots found. Scrape first." });
    }

    const nonFollowers = difference(latest.following, latest.followers).sort();
    const mutuals = intersection(latest.following, latest.followers).sort();
    const newFollowers = previous ? difference(latest.followers, previous.followers).sort() : [];
    const lostFollowers = previous ? difference(previous.followers, latest.followers).sort() : [];

    return res.json({
      account: snapshotBundle.account,
      latestSnapshot: {
        id: latest.id,
        created_at: latest.created_at
      },
      previousSnapshot: previous
        ? {
            id: previous.id,
            created_at: previous.created_at
          }
        : null,
      counts: {
        followers: latest.followers.length,
        following: latest.following.length,
        nonFollowers: nonFollowers.length,
        mutuals: mutuals.length,
        newFollowers: newFollowers.length,
        lostFollowers: lostFollowers.length
      },
      nonFollowers,
      mutuals,
      newFollowers,
      lostFollowers
    });
  } catch (error) {
    return res.status(500).json({
      error: "Compare failed",
      details: error.message || "Unknown error"
    });
  }
});

const server = app.listen(config.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Backend running on http://localhost:${config.port}`);
});

const shutdown = async () => {
  server.close(async () => {
    await shutdownBrowser();
    process.exit(0);
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
