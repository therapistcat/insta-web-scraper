import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { config } from "./config.js";

let browser;

function randomDelayMs(min = config.minDelayMs, max = config.maxDelayMs) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function humanPause(page, min, max) {
  await page.waitForTimeout(randomDelayMs(min, max));
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeSessionKey(value) {
  return String(value || "default")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "_")
    .slice(0, 80);
}

function resolveLoginConfig(loginOverride) {
  const overrideUsername = String(loginOverride?.username || "").trim();
  const overridePassword = String(loginOverride?.password || "");
  const useOverride = Boolean(overrideUsername && overridePassword);

  const loginUsername = useOverride ? overrideUsername : config.instagramLoginUsername;
  const loginPassword = useOverride ? overridePassword : config.instagramLoginPassword;

  const defaultStatePath = config.sessionStatePath;
  const sessionStatePath = useOverride
    ? path.resolve(path.dirname(defaultStatePath), `${safeSessionKey(loginUsername)}-storage.json`)
    : defaultStatePath;

  return {
    loginUsername,
    loginPassword,
    sessionStatePath,
    source: useOverride ? "custom" : "default"
  };
}

async function ensureBrowser() {
  if (browser) return browser;
  const launchOptions = {
    headless: config.playwrightHeadless,
    slowMo: config.playwrightSlowMo
  };

  if (config.browserProxyServer) {
    launchOptions.proxy = { server: config.browserProxyServer };
  }

  browser = await chromium.launch(launchOptions);
  return browser;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function maybeDismissPostLoginPrompts(page) {
  const notNowByText = page.getByRole("button", { name: /not now/i });
  const saveInfoBtn = page.getByRole("button", { name: /save info/i });

  if (await notNowByText.first().isVisible().catch(() => false)) {
    await notNowByText.first().click().catch(() => {});
    await humanPause(page);
  }

  if (await saveInfoBtn.first().isVisible().catch(() => false)) {
    await page.getByRole("button", { name: /not now/i }).first().click().catch(() => {});
    await humanPause(page);
  }
}

async function isLoggedIn(page) {
  await page.goto("https://www.instagram.com/", { waitUntil: "domcontentloaded" });
  await humanPause(page);

  if (page.url().includes("/accounts/login")) return false;

  const passwordInput = page.locator("input[type='password']");
  if ((await passwordInput.count()) > 0 && (await passwordInput.first().isVisible().catch(() => false))) {
    return false;
  }

  const loginButton = page.getByRole("button", { name: /log in/i });
  if ((await loginButton.count()) > 0 && (await loginButton.first().isVisible().catch(() => false))) {
    return false;
  }

  return true;
}

async function performLogin(page, loginConfig) {
  await page.goto("https://www.instagram.com/accounts/login/", { waitUntil: "domcontentloaded" });
  const usernameInput = page
    .locator(
      "input[name='username'], input[autocomplete='username'], input[aria-label*='Mobile' i], input[placeholder*='email' i], input[type='text']"
    )
    .first();
  const passwordInput = page.locator("input[name='password'], input[type='password']").first();

  await usernameInput.waitFor({ state: "visible", timeout: 60_000 });
  await passwordInput.waitFor({ state: "visible", timeout: 60_000 });

  await usernameInput.fill(loginConfig.loginUsername);
  await humanPause(page, 250, 650);
  await passwordInput.fill(loginConfig.loginPassword);
  await humanPause(page, 250, 650);

  const loginButton = page.locator("button[type='submit']").first();
  if ((await loginButton.count()) > 0) {
    await loginButton.click();
  } else {
    await page.keyboard.press("Enter");
  }

  try {
    await Promise.race([
      page.waitForURL((url) => !url.pathname.startsWith("/accounts/login"), { timeout: 60_000 }),
      page.waitForSelector("nav, main, section", { timeout: 60_000 })
    ]);
  } catch {
    // Instagram can keep network activity alive; continue to explicit URL/error checks below.
  }
  await humanPause(page, 800, 1800);

  const currentUrl = page.url();
  if (currentUrl.includes("/accounts/login")) {
    const challengeText = await page
      .locator("div[role='alert'], span, p")
      .allTextContents()
      .then((texts) =>
        texts
          .map((text) => text.trim())
          .find((text) =>
            /(incorrect|wrong|try again|challenge|security code|confirm|suspicious|unusual)/i.test(text)
          ) || ""
      )
      .catch(() => "");

    throw new Error(
      challengeText
        ? `Instagram login did not complete: ${challengeText}`
        : "Instagram login did not complete. Check credentials or complete any challenge manually in headed mode."
    );
  }

  await maybeDismissPostLoginPrompts(page);
}

async function createContext(loginConfig) {
  const activeBrowser = await ensureBrowser();
  const hasState = await fileExists(loginConfig.sessionStatePath);

  const context = await activeBrowser.newContext({
    storageState: hasState ? loginConfig.sessionStatePath : undefined,
    viewport: { width: 1440, height: 900 }
  });

  const page = await context.newPage();

  if (!(await isLoggedIn(page))) {
    await performLogin(page, loginConfig);
    await fs.mkdir(path.dirname(loginConfig.sessionStatePath), { recursive: true });
    await context.storageState({ path: loginConfig.sessionStatePath });
  }

  return { context, page };
}

function parseInstagramCount(rawText) {
  if (!rawText) return { value: null, precise: false };
  const text = String(rawText).toLowerCase().replace(/\u00a0/g, " ").trim();
  const match = text.match(/([\d.,]+)\s*([kmb])?/i);
  if (!match) return { value: null, precise: false };

  const numberPart = match[1];
  const suffix = (match[2] || "").toLowerCase();
  if (!suffix) {
    const digits = numberPart.replace(/[^\d]/g, "");
    if (!digits) return { value: null, precise: false };
    return { value: Number(digits), precise: true };
  }

  const normalized = numberPart.includes(",") && !numberPart.includes(".")
    ? numberPart.replace(",", ".")
    : numberPart.replace(/,/g, "");
  const base = Number.parseFloat(normalized);
  if (!Number.isFinite(base)) return { value: null, precise: false };

  const multiplier = suffix === "k" ? 1_000 : suffix === "m" ? 1_000_000 : 1_000_000_000;
  return { value: Math.round(base * multiplier), precise: false };
}

async function getExpectedCountFromProfile(page, normalizedUsername, type) {
  const link = page
    .locator(`a[href='/${normalizedUsername}/${type}/'], a[href='/${normalizedUsername}/${type}']`)
    .first();
  if ((await link.count()) === 0) {
    return { value: null, precise: false };
  }

  const details = await link.evaluate((node) => {
    const titleNode = node.querySelector("span[title]");
    const aria = node.getAttribute("aria-label") || "";
    return {
      text: node.textContent || "",
      title: titleNode ? titleNode.getAttribute("title") || "" : "",
      aria
    };
  });

  const byTitle = parseInstagramCount(details.title);
  if (byTitle.value !== null) return byTitle;
  const byAria = parseInstagramCount(details.aria);
  if (byAria.value !== null) return byAria;
  return parseInstagramCount(details.text);
}

async function openRelationshipView(page, username, type) {
  const normalizedUsername = username.replace(/^@/, "");
  const profileUrl = `https://www.instagram.com/${normalizedUsername}/`;
  const targetUrl = `https://www.instagram.com/${normalizedUsername}/${type}/`;

  await page.goto(profileUrl, { waitUntil: "domcontentloaded" });
  await humanPause(page, 500, 1200);

  const expectedCount = await getExpectedCountFromProfile(page, normalizedUsername, type);

  const linkByHref = page
    .locator(`a[href='/${normalizedUsername}/${type}/'], a[href='/${normalizedUsername}/${type}']`)
    .first();
  const linkByText = page.getByRole("link", {
    name: type === "followers" ? /followers/i : /following/i
  });

  if ((await linkByHref.count()) > 0 && (await linkByHref.isVisible().catch(() => false))) {
    await linkByHref.click();
  } else if ((await linkByText.count()) > 0 && (await linkByText.first().isVisible().catch(() => false))) {
    await linkByText.first().click();
  } else {
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
  }

  try {
    await Promise.race([
      page.waitForSelector("div[role='dialog']", { timeout: 25_000 }),
      page.waitForURL((url) => url.pathname.includes(`/${type}`), { timeout: 25_000 })
    ]);
  } catch {
    await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
  }
  await humanPause(page);

  const viewMode = (await page.locator("div[role='dialog']").first().isVisible().catch(() => false))
    ? "dialog"
    : "page";

  return { viewMode, expectedCount };
}

async function collectRelationshipUsernames(page, viewMode) {
  return page.evaluate((mode) => {
    const usernameRegex = /^\/([A-Za-z0-9._]+)\/?$/;
    const reserved = new Set([
      "about",
      "accounts",
      "api",
      "developer",
      "developers",
      "direct",
      "explore",
      "legal",
      "privacy",
      "reels",
      "stories",
      "terms"
    ]);

    const selectors =
      mode === "dialog"
        ? ["div[role='dialog'] a[href^='/']"]
        : ["main a[href^='/']", "article a[href^='/']"];

    const usernames = new Set();
    for (const selector of selectors) {
      const anchors = document.querySelectorAll(selector);
      for (const anchor of anchors) {
        const href = anchor.getAttribute("href");
        if (!href) continue;
        const match = href.match(usernameRegex);
        if (!match || !match[1]) continue;
        const candidate = match[1].toLowerCase();
        if (reserved.has(candidate)) continue;

        const label = (anchor.textContent || "").replace(/^@/, "").trim().toLowerCase();
        if (!label || label === candidate || label.includes("follow")) {
          usernames.add(candidate);
          continue;
        }

        const hasUsernameLookingText = /^[a-z0-9._]+$/i.test(label);
        if (hasUsernameLookingText) {
          usernames.add(candidate);
        }
      }
    }

    return Array.from(usernames);
  }, viewMode);
}

async function scrollDialogStep(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector("div[role='dialog']");
    if (!dialog) return { moved: false, atBottom: true };

    const candidates = [dialog, ...dialog.querySelectorAll("*")];
    let container = null;
    let bestDelta = 0;

    for (const node of candidates) {
      const style = window.getComputedStyle(node);
      const isScrollable =
        (style.overflowY === "scroll" || style.overflowY === "auto") &&
        node.scrollHeight > node.clientHeight + 2;
      if (!isScrollable) continue;

      const delta = node.scrollHeight - node.clientHeight;
      if (delta > bestDelta) {
        bestDelta = delta;
        container = node;
      }
    }

    if (!container) return { moved: false, atBottom: true };

    const beforeTop = container.scrollTop;
    const step = Math.max(container.clientHeight * 0.9, 420);
    container.scrollTop = Math.min(container.scrollTop + step, container.scrollHeight);

    const moved = container.scrollTop > beforeTop;
    const atBottom = container.scrollTop + container.clientHeight >= container.scrollHeight - 2;
    return { moved, atBottom };
  });
}

async function scrollPageStep(page) {
  return page.evaluate(() => {
    const beforeY = window.scrollY;
    const beforeHeight = document.body.scrollHeight;
    window.scrollBy(0, Math.max(window.innerHeight * 0.9, 550));
    const afterY = window.scrollY;
    const afterHeight = document.body.scrollHeight;
    const moved = afterY > beforeY || afterHeight > beforeHeight;
    const atBottom = Math.ceil(window.scrollY + window.innerHeight) >= document.body.scrollHeight - 2;
    return { moved, atBottom };
  });
}

function createNetworkUsernameCollector(page, type) {
  const usernames = new Set();
  let reachedEnd = false;
  let relevantResponseCount = 0;
  let userId = null;
  const endpointRegex = new RegExp(`/api/v1/friendships/(\\d+)/${type}/`, "i");

  const onResponse = async (response) => {
    try {
      const url = response.url();
      const endpointMatch = url.match(endpointRegex);
      if (!endpointMatch) return;
      if (!userId && endpointMatch[1]) userId = endpointMatch[1];

      const contentType = response.headers()["content-type"] || "";
      if (!contentType.includes("json")) return;

      const payload = await response.json().catch(() => null);
      if (!payload || !Array.isArray(payload.users)) return;

      relevantResponseCount += 1;
      for (const user of payload.users) {
        const candidate = String(user?.username || "").trim().toLowerCase();
        if (candidate) usernames.add(candidate);
      }

      if (
        Object.prototype.hasOwnProperty.call(payload, "next_max_id") &&
        (!payload.next_max_id || String(payload.next_max_id).trim() === "")
      ) {
        reachedEnd = true;
      } else if (payload.big_list === false) {
        reachedEnd = true;
      }
    } catch {
      // ignore parsing errors
    }
  };

  page.on("response", onResponse);

  return {
    snapshot() {
      return Array.from(usernames);
    },
    isEndReached() {
      return reachedEnd;
    },
    getResponseCount() {
      return relevantResponseCount;
    },
    getUserId() {
      return userId;
    },
    dispose() {
      page.off("response", onResponse);
    }
  };
}

async function fetchRelationshipUsernamesViaApi(context, userId, type) {
  const usernames = new Set();
  let nextMaxId = "";
  let pageCount = 0;
  let reachedEnd = false;

  while (pageCount < 600) {
    const url = nextMaxId
      ? `https://www.instagram.com/api/v1/friendships/${userId}/${type}/?count=12&max_id=${encodeURIComponent(nextMaxId)}&search_surface=follow_list_page`
      : `https://www.instagram.com/api/v1/friendships/${userId}/${type}/?count=12&search_surface=follow_list_page`;

    const response = await context.request.get(url, {
      headers: {
        "x-ig-app-id": "936619743392459",
        "x-requested-with": "XMLHttpRequest"
      }
    });

    if (!response.ok()) {
      break;
    }

    const payload = await response.json().catch(() => null);
    if (!payload || !Array.isArray(payload.users)) break;

    for (const user of payload.users) {
      const candidate = String(user?.username || "").trim().toLowerCase();
      if (candidate) usernames.add(candidate);
    }

    pageCount += 1;
    if (!payload.next_max_id || String(payload.next_max_id).trim() === "") {
      reachedEnd = true;
      break;
    }
    nextMaxId = String(payload.next_max_id);
    await sleep(randomDelayMs(180, 420));
  }

  return {
    usernames: Array.from(usernames).sort(),
    pageCount,
    reachedEnd
  };
}

async function scrollRelationshipUntilEnd(page, viewMode, expectedCount, networkCollector) {
  const usernames = new Set();
  let previousCount = 0;
  let noGrowthPasses = 0;
  let noMovementPasses = 0;
  const maxIterations = 700;

  for (let i = 0; i < maxIterations; i += 1) {
    const batch = await collectRelationshipUsernames(page, viewMode);
    for (const username of batch) usernames.add(username);
    for (const username of networkCollector.snapshot()) usernames.add(username);

    const currentCount = usernames.size;
    if (currentCount === previousCount) {
      noGrowthPasses += 1;
    } else {
      noGrowthPasses = 0;
    }
    previousCount = currentCount;

    if (expectedCount?.precise && expectedCount.value !== null && currentCount >= expectedCount.value) {
      break;
    }

    const metrics = viewMode === "dialog" ? await scrollDialogStep(page) : await scrollPageStep(page);
    if (!metrics.moved) {
      noMovementPasses += 1;
    } else {
      noMovementPasses = 0;
    }

    const preciseTargetPending =
      expectedCount?.precise && expectedCount.value !== null && currentCount < expectedCount.value;

    if (preciseTargetPending && noMovementPasses >= 8) {
      await page.evaluate((mode) => {
        if (mode === "dialog") {
          const dialog = document.querySelector("div[role='dialog']");
          if (!dialog) return;
          const candidates = [dialog, ...dialog.querySelectorAll("*")];
          let container = null;
          let bestDelta = 0;
          for (const node of candidates) {
            const style = window.getComputedStyle(node);
            const isScrollable =
              (style.overflowY === "scroll" || style.overflowY === "auto") &&
              node.scrollHeight > node.clientHeight + 2;
            if (!isScrollable) continue;
            const delta = node.scrollHeight - node.clientHeight;
            if (delta > bestDelta) {
              bestDelta = delta;
              container = node;
            }
          }
          if (container) {
            container.scrollTop = Math.max(0, container.scrollTop - Math.max(260, container.clientHeight * 0.4));
            container.scrollTop = container.scrollHeight;
          }
        } else {
          window.scrollBy(0, -300);
          window.scrollBy(0, 700);
        }
      }, viewMode);
      await humanPause(page, 900, 1800);
    }

    const noProgressEnoughToStop = preciseTargetPending
      ? noGrowthPasses >= 26 && noMovementPasses >= 20
      : noGrowthPasses >= 8 && noMovementPasses >= 6;

    if (networkCollector.isEndReached() && noGrowthPasses >= 5) {
      break;
    }

    if (noProgressEnoughToStop) {
      break;
    }

    await humanPause(page, 350, 900);
  }

  return Array.from(usernames).sort();
}

function sameUserSet(left, right) {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return left.every((item) => rightSet.has(item));
}

async function scrapeRelationshipWithRecheck(context, page, instagramUsername, type) {
  const maxAttempts = 5;
  let best = [];
  let previous = [];
  let expectedCount = { value: null, precise: false };
  let finalViewMode = "dialog";
  let usedApiPagination = false;
  let apiPageCount = 0;
  let apiReachedEnd = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const networkCollector = createNetworkUsernameCollector(page, type);
    const { viewMode, expectedCount: expected } = await openRelationshipView(page, instagramUsername, type);
    finalViewMode = viewMode;
    if (expectedCount.value === null && expected.value !== null) {
      expectedCount = expected;
    }

    let usernames;
    try {
      for (let i = 0; i < 5 && !networkCollector.getUserId(); i += 1) {
        if (viewMode === "dialog") {
          await scrollDialogStep(page);
        } else {
          await scrollPageStep(page);
        }
        await humanPause(page, 250, 600);
      }

      const userId = networkCollector.getUserId();
      if (userId) {
        const apiResult = await fetchRelationshipUsernamesViaApi(context, userId, type);
        usedApiPagination = true;
        apiPageCount = Math.max(apiPageCount, apiResult.pageCount);
        apiReachedEnd = apiReachedEnd || apiResult.reachedEnd;

        const merged = new Set([...apiResult.usernames, ...networkCollector.snapshot()]);
        usernames = Array.from(merged).sort();

        if (apiResult.reachedEnd) {
          return {
            usernames,
            expectedCount: expectedCount.value,
            preciseExpectedCount: expectedCount.precise,
            verified:
              expectedCount.value === null ||
              !expectedCount.precise ||
              usernames.length === expectedCount.value ||
              apiResult.reachedEnd,
            complete:
              expectedCount.value === null ||
              !expectedCount.precise ||
              usernames.length === expectedCount.value ||
              apiResult.reachedEnd,
            attempts: attempt,
            viewMode,
            usedApiPagination: true,
            apiPageCount: apiResult.pageCount,
            apiReachedEnd: apiResult.reachedEnd
          };
        }
      } else {
        usernames = await scrollRelationshipUntilEnd(page, viewMode, expectedCount, networkCollector);
      }
    } finally {
      networkCollector.dispose();
    }

    if (usernames.length > best.length) best = usernames;

    if (expectedCount.precise && expectedCount.value !== null && usernames.length === expectedCount.value) {
      return {
        usernames,
        expectedCount: expectedCount.value,
        preciseExpectedCount: true,
        verified: true,
        attempts: attempt,
        viewMode
      };
    }

    if (!expectedCount.precise && attempt > 1 && sameUserSet(usernames, previous)) {
      return {
        usernames,
        expectedCount: expectedCount.value,
        preciseExpectedCount: false,
        verified: true,
        complete: true,
        attempts: attempt,
        viewMode,
        usedApiPagination,
        apiPageCount,
        apiReachedEnd
      };
    }

    previous = usernames;
    await humanPause(page, 600, 1400);
  }

  if (expectedCount.precise && expectedCount.value > 0 && best.length === 0) {
    throw new Error(
      `Could not load any ${type}. Expected ${expectedCount.value}, scraped 0 after ${maxAttempts} attempts.`
    );
  }

  return {
    usernames: best,
    expectedCount: expectedCount.value,
    preciseExpectedCount: expectedCount.precise,
    verified:
      expectedCount.value === null ||
      !expectedCount.precise ||
      (expectedCount.precise && best.length === expectedCount.value) ||
      (usedApiPagination && apiReachedEnd),
    complete:
      expectedCount.value === null ||
      !expectedCount.precise ||
      (expectedCount.precise && best.length === expectedCount.value) ||
      (usedApiPagination && apiReachedEnd),
    attempts: maxAttempts,
    viewMode: finalViewMode,
    usedApiPagination,
    apiPageCount,
    apiReachedEnd
  };
}

export async function scrapeFollowersAndFollowing(instagramUsername, loginOverride = null) {
  const loginConfig = resolveLoginConfig(loginOverride);
  const { context, page } = await createContext(loginConfig);

  try {
    const followersResult = await scrapeRelationshipWithRecheck(
      context,
      page,
      instagramUsername,
      "followers"
    );

    await humanPause(page, 500, 1400);

    const followingResult = await scrapeRelationshipWithRecheck(
      context,
      page,
      instagramUsername,
      "following"
    );

    await context.storageState({ path: loginConfig.sessionStatePath });

    return {
      followers: followersResult.usernames,
      following: followingResult.usernames,
      login: {
        username: loginConfig.loginUsername,
        source: loginConfig.source
      },
      verification: {
        followers: {
          expectedCount: followersResult.expectedCount,
          scrapedCount: followersResult.usernames.length,
          missingCount:
            typeof followersResult.expectedCount === "number"
              ? Math.max(0, followersResult.expectedCount - followersResult.usernames.length)
              : null,
          preciseExpectedCount: followersResult.preciseExpectedCount,
          verified: followersResult.verified,
          complete: followersResult.complete,
          attempts: followersResult.attempts,
          viewMode: followersResult.viewMode,
          usedApiPagination: followersResult.usedApiPagination,
          apiPageCount: followersResult.apiPageCount,
          apiReachedEnd: followersResult.apiReachedEnd
        },
        following: {
          expectedCount: followingResult.expectedCount,
          scrapedCount: followingResult.usernames.length,
          missingCount:
            typeof followingResult.expectedCount === "number"
              ? Math.max(0, followingResult.expectedCount - followingResult.usernames.length)
              : null,
          preciseExpectedCount: followingResult.preciseExpectedCount,
          verified: followingResult.verified,
          complete: followingResult.complete,
          attempts: followingResult.attempts,
          viewMode: followingResult.viewMode,
          usedApiPagination: followingResult.usedApiPagination,
          apiPageCount: followingResult.apiPageCount,
          apiReachedEnd: followingResult.apiReachedEnd
        }
      }
    };
  } finally {
    await context.close();
  }
}

export async function shutdownBrowser() {
  if (browser) {
    await browser.close();
    browser = null;
  }
}
