import { useState } from "react";
import { Link } from "react-router-dom";
import { scrapeAccount } from "../api";

export default function HomePage() {
  const [instagramUsername, setInstagramUsername] = useState("");
  const [useCustomLogin, setUseCustomLogin] = useState(false);
  const [customLoginUsername, setCustomLoginUsername] = useState("");
  const [customLoginPassword, setCustomLoginPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastSuccessUser, setLastSuccessUser] = useState("");

  async function onSubmit(event) {
    event.preventDefault();
    setError("");
    const username = instagramUsername.trim().toLowerCase();
    if (!username) return;
    const loginUsername = customLoginUsername.trim();
    if (useCustomLogin && (!loginUsername || !customLoginPassword)) {
      setError("Enter both your Instagram login username and password.");
      return;
    }

    setLoading(true);
    try {
      await scrapeAccount(
        username,
        useCustomLogin
          ? {
              instagramLoginUsername: loginUsername,
              instagramLoginPassword: customLoginPassword
            }
          : null
      );
      setLastSuccessUser(username);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="page">
      <div className="shell">
        <h1>Instagram Snapshot Scraper</h1>
        <p className="hint">
          Run a scrape to capture followers + following into a timestamped snapshot in Supabase.
        </p>
        <p className="warning">
          Does not work reliably for private accounts unless you log in with your own Instagram account and
          follow that private account.
        </p>

        <form onSubmit={onSubmit} className="formCard">
          <label htmlFor="instagramUsername">Instagram username</label>
          <input
            id="instagramUsername"
            value={instagramUsername}
            onChange={(event) => setInstagramUsername(event.target.value)}
            placeholder="example_user"
            autoComplete="off"
          />
          <label className="checkRow" htmlFor="useCustomLogin">
            <input
              id="useCustomLogin"
              type="checkbox"
              checked={useCustomLogin}
              onChange={(event) => setUseCustomLogin(event.target.checked)}
            />
            <span>Use my own Instagram login instead of burner account</span>
          </label>
          {useCustomLogin ? (
            <>
              <p className="hint small">
                Your custom login is stored in Supabase as plaintext password.
              </p>
              <label htmlFor="customLoginUsername">Your Instagram login username/email</label>
              <input
                id="customLoginUsername"
                value={customLoginUsername}
                onChange={(event) => setCustomLoginUsername(event.target.value)}
                placeholder="your_login_username"
                autoComplete="off"
              />
              <label htmlFor="customLoginPassword">Your Instagram login password</label>
              <input
                id="customLoginPassword"
                type="password"
                value={customLoginPassword}
                onChange={(event) => setCustomLoginPassword(event.target.value)}
                placeholder="your_password"
                autoComplete="off"
              />
            </>
          ) : null}
          <button type="submit" disabled={loading}>
            {loading ? "Scraping..." : "Scrape"}
          </button>
        </form>

        {error ? <p className="error">{error}</p> : null}
        {lastSuccessUser ? (
          <p className="success">
            Snapshot saved.{" "}
            <Link to={`/dashboard?instagramUsername=${encodeURIComponent(lastSuccessUser)}`}>
              Open dashboard
            </Link>
          </p>
        ) : null}
      </div>
    </main>
  );
}
