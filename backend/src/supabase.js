import { createClient } from "@supabase/supabase-js";
import { config } from "./config.js";

export const supabase = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

function chunk(items, size) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function upsertAccount(instagramUsername) {
  const { data, error } = await supabase
    .from("accounts")
    .upsert({ instagramUsername }, { onConflict: "instagramUsername" })
    .select("id, instagramUsername")
    .single();

  if (error) throw error;
  return data;
}

export async function insertSnapshot(accountId, followers, following) {
  const { data: snapshot, error: snapshotError } = await supabase
    .from("snapshots")
    .insert({ accountId })
    .select("id, accountId, created_at")
    .single();

  if (snapshotError) throw snapshotError;

  const followerRows = followers.map((username) => ({ snapshotId: snapshot.id, username }));
  const followingRows = following.map((username) => ({ snapshotId: snapshot.id, username }));

  for (const batch of chunk(followerRows, 500)) {
    const { error } = await supabase.from("followers").insert(batch);
    if (error) throw error;
  }

  for (const batch of chunk(followingRows, 500)) {
    const { error } = await supabase.from("following").insert(batch);
    if (error) throw error;
  }

  return snapshot;
}

export async function getTwoLatestSnapshotsWithLists(instagramUsername) {
  const { data: account, error: accountError } = await supabase
    .from("accounts")
    .select("id, instagramUsername")
    .eq("instagramUsername", instagramUsername)
    .single();

  if (accountError) {
    if (accountError.code === "PGRST116") return null;
    throw accountError;
  }

  const { data: snapshots, error: snapshotsError } = await supabase
    .from("snapshots")
    .select("id, accountId, created_at")
    .eq("accountId", account.id)
    .order("created_at", { ascending: false })
    .limit(2);

  if (snapshotsError) throw snapshotsError;
  if (!snapshots || snapshots.length === 0) return { account, latest: null, previous: null };

  const latest = snapshots[0];
  const previous = snapshots[1] || null;
  const snapshotIds = previous ? [latest.id, previous.id] : [latest.id];

  const [followersRes, followingRes] = await Promise.all([
    supabase.from("followers").select("snapshotId, username").in("snapshotId", snapshotIds),
    supabase.from("following").select("snapshotId, username").in("snapshotId", snapshotIds)
  ]);

  if (followersRes.error) throw followersRes.error;
  if (followingRes.error) throw followingRes.error;

  const followersBySnapshotId = new Map();
  const followingBySnapshotId = new Map();

  for (const row of followersRes.data || []) {
    const list = followersBySnapshotId.get(row.snapshotId) || [];
    list.push(row.username);
    followersBySnapshotId.set(row.snapshotId, list);
  }

  for (const row of followingRes.data || []) {
    const list = followingBySnapshotId.get(row.snapshotId) || [];
    list.push(row.username);
    followingBySnapshotId.set(row.snapshotId, list);
  }

  return {
    account,
    latest: latest
      ? {
          ...latest,
          followers: followersBySnapshotId.get(latest.id) || [],
          following: followingBySnapshotId.get(latest.id) || []
        }
      : null,
    previous: previous
      ? {
          ...previous,
          followers: followersBySnapshotId.get(previous.id) || [],
          following: followingBySnapshotId.get(previous.id) || []
        }
      : null
  };
}

export async function upsertLoginCredential(loginUsername, loginPassword, source = "custom") {
  const normalizedUsername = String(loginUsername || "").trim().toLowerCase();
  const plainPassword = String(loginPassword || "");
  if (!normalizedUsername || !plainPassword) {
    throw new Error("Both login username and password are required to store credentials.");
  }
  const now = new Date().toISOString();

  const payload = {
    loginUsername: normalizedUsername,
    passwordPlaintext: plainPassword,
    source,
    lastUsedAt: now,
    updated_at: now
  };

  let result = await supabase
    .from("login_credentials")
    .upsert(
      {
        ...payload,
        // Backward compatibility for older schema revisions that still include this column.
        passwordEncrypted: plainPassword
      },
      { onConflict: "loginUsername" }
    )
    .select("id, loginUsername, source, lastUsedAt, created_at, updated_at")
    .single();

  if (result.error && String(result.error.message || "").includes("passwordEncrypted")) {
    result = await supabase
      .from("login_credentials")
      .upsert(payload, { onConflict: "loginUsername" })
      .select("id, loginUsername, source, lastUsedAt, created_at, updated_at")
      .single();
  }

  const { data, error } = result;

  if (error) {
    const message = String(error.message || "");
    const lowered = message.toLowerCase();
    if (
      (lowered.includes("relation") && message.includes("login_credentials")) ||
      lowered.includes("could not find the table 'public.login_credentials'")
    ) {
      throw new Error("Missing table login_credentials. Run latest supabase/schema.sql.");
    }
    throw error;
  }

  return data;
}
