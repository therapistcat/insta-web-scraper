import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { compareAccount, scrapeAccount } from "../api";
import UserListCard from "../components/UserListCard";

export default function DashboardPage() {
  const [searchParams] = useSearchParams();
  const username = useMemo(
    () => String(searchParams.get("instagramUsername") || "").trim().toLowerCase(),
    [searchParams]
  );

  const [loading, setLoading] = useState(true);
  const [rescraping, setRescraping] = useState(false);
  const [useCustomLogin, setUseCustomLogin] = useState(false);
  const [customLoginUsername, setCustomLoginUsername] = useState("");
  const [customLoginPassword, setCustomLoginPassword] = useState("");
  const [error, setError] = useState("");
  const [data, setData] = useState(null);

  async function loadCompare() {
    if (!username) return;
    setLoading(true);
    setError("");
    try {
      const result = await compareAccount(username);
      setData(result);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadCompare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);

  async function handleRescrape() {
    const loginUsername = customLoginUsername.trim();
    if (useCustomLogin && (!loginUsername || !customLoginPassword)) {
      setError("Enter both your Instagram login username and password for custom re-scrape.");
      return;
    }

    setRescraping(true);
    setError("");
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
      await loadCompare();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setRescraping(false);
    }
  }

  if (!username) {
    return (
      <main className="page">
        <div className="shell">
          <p className="error">
            Missing username. Return to <Link to="/">home</Link> and run a scrape first.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="shell wide">
        <div className="dashboardHeader">
          <div>
            <h1>@{username} Dashboard</h1>
            <p className="hint">
              Latest snapshot: {data?.latestSnapshot?.created_at || "Not available"}
            </p>
          </div>
          <div className="headerActions">
            <Link to="/">Back</Link>
            <button onClick={handleRescrape} disabled={rescraping || loading}>
              {rescraping ? "Re-scraping..." : "Re-scrape"}
            </button>
          </div>
        </div>
        <section className="formCard compact">
          <p className="hint">
            Private account note: scrape works best when logged in with an account that already follows
            that private account.
          </p>
          <label className="checkRow" htmlFor="dashboardUseCustomLogin">
            <input
              id="dashboardUseCustomLogin"
              type="checkbox"
              checked={useCustomLogin}
              onChange={(event) => setUseCustomLogin(event.target.checked)}
            />
            <span>Use my own Instagram login for re-scrape</span>
          </label>
          {useCustomLogin ? (
            <>
              <p className="hint small">
                Your custom login is stored in Supabase as plaintext password.
              </p>
              <label htmlFor="dashboardCustomLoginUsername">Your Instagram login username/email</label>
              <input
                id="dashboardCustomLoginUsername"
                value={customLoginUsername}
                onChange={(event) => setCustomLoginUsername(event.target.value)}
                placeholder="your_login_username"
                autoComplete="off"
              />
              <label htmlFor="dashboardCustomLoginPassword">Your Instagram login password</label>
              <input
                id="dashboardCustomLoginPassword"
                type="password"
                value={customLoginPassword}
                onChange={(event) => setCustomLoginPassword(event.target.value)}
                placeholder="your_password"
                autoComplete="off"
              />
            </>
          ) : null}
        </section>

        {loading ? <p className="hint">Loading comparison...</p> : null}
        {error ? <p className="error">{error}</p> : null}

        {!loading && !error && data ? (
          <>
            <section className="statsGrid">
              <article className="statCard">
                <h2>Followers</h2>
                <p>{data.counts.followers}</p>
              </article>
              <article className="statCard">
                <h2>Following</h2>
                <p>{data.counts.following}</p>
              </article>
              <article className="statCard">
                <h2>Non-Followers</h2>
                <p>{data.counts.nonFollowers}</p>
              </article>
              <article className="statCard">
                <h2>Mutuals</h2>
                <p>{data.counts.mutuals}</p>
              </article>
            </section>

            <section className="cardGrid">
              <UserListCard
                title="Non-Followers"
                users={data.nonFollowers}
                emptyText="No non-followers found."
              />
              <UserListCard title="Mutuals" users={data.mutuals} emptyText="No mutuals found." />
              <UserListCard
                title="New Followers"
                users={data.newFollowers}
                emptyText="No new followers since previous snapshot."
              />
              <UserListCard
                title="Lost Followers"
                users={data.lostFollowers}
                emptyText="No lost followers since previous snapshot."
              />
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}
