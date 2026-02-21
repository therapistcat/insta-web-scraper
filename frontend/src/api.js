const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

async function parseResponse(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.details || data.error || "Request failed");
  }
  return data;
}

export async function scrapeAccount(instagramUsername, loginOptions = null) {
  const body = { instagramUsername };
  if (loginOptions?.instagramLoginUsername && loginOptions?.instagramLoginPassword) {
    body.instagramLoginUsername = loginOptions.instagramLoginUsername;
    body.instagramLoginPassword = loginOptions.instagramLoginPassword;
  }

  const response = await fetch(`${API_BASE_URL}/scrape`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  return parseResponse(response);
}

export async function compareAccount(instagramUsername) {
  const response = await fetch(
    `${API_BASE_URL}/compare?instagramUsername=${encodeURIComponent(instagramUsername)}`
  );
  return parseResponse(response);
}
