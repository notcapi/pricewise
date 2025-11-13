import { delay } from "@/lib/utils";

type RobotsDirectives = {
  allows: string[];
  disallows: string[];
  crawlDelay?: number;
  fetchedAt: number;
  userAgent: string; // Track which user-agent these rules apply to
};

type RobotsCacheEntry = {
  globalRules: RobotsDirectives; // Rules for "*"
  specificRules: Map<string, RobotsDirectives>; // Rules for specific user-agents
  fetchedAt: number;
};

const robotsCache = new Map<string, RobotsCacheEntry>();
const CACHE_TTL = 1000 * 60 * 15; // 15 minutes
const BOT_USER_AGENT = "ScrapeWiseBot";

const fetchWithTimeout = async (url: string, timeout = 8000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "ScrapeWiseBot/1.0 (+https://example.com; contacto@scrapewise.local)",
      },
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Enhanced robots.txt parser that handles multiple user-agents
 * Returns a map of user-agent -> directives
 */
const parseRobots = (content: string): RobotsCacheEntry => {
  const lines = content.split(/\r?\n/);
  const specificRules = new Map<string, RobotsDirectives>();
  let globalRules: RobotsDirectives = {
    allows: [],
    disallows: [],
    fetchedAt: Date.now(),
    userAgent: "*",
  };

  let currentUserAgents: string[] = [];
  let currentDirectives: Partial<RobotsDirectives> = {
    allows: [],
    disallows: [],
  };

  const saveCurrentBlock = () => {
    if (currentUserAgents.length === 0) return;

    for (const ua of currentUserAgents) {
      const normalized = ua.toLowerCase();
      const rules: RobotsDirectives = {
        allows: currentDirectives.allows || [],
        disallows: currentDirectives.disallows || [],
        crawlDelay: currentDirectives.crawlDelay,
        fetchedAt: Date.now(),
        userAgent: ua,
      };

      if (normalized === "*") {
        globalRules = rules;
      } else {
        specificRules.set(normalized, rules);
      }
    }

    // Reset for next block
    currentUserAgents = [];
    currentDirectives = { allows: [], disallows: [] };
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const colonIndex = line.indexOf(":");
    if (colonIndex === -1) continue;

    const directive = line.slice(0, colonIndex).trim().toLowerCase();
    const value = line.slice(colonIndex + 1).trim();

    if (directive === "user-agent") {
      // New user-agent block - save previous block if exists
      if (currentUserAgents.length > 0) {
        saveCurrentBlock();
      }
      currentUserAgents.push(value);
    } else if (currentUserAgents.length > 0) {
      // We're inside a user-agent block
      switch (directive) {
        case "allow":
          currentDirectives.allows = currentDirectives.allows || [];
          currentDirectives.allows.push(value);
          break;
        case "disallow":
          currentDirectives.disallows = currentDirectives.disallows || [];
          currentDirectives.disallows.push(value);
          break;
        case "crawl-delay": {
          const parsed = parseFloat(value);
          if (!Number.isNaN(parsed) && parsed > 0) {
            currentDirectives.crawlDelay = parsed;
          }
          break;
        }
        default:
          // Ignore unknown directives
          break;
      }
    }
  }

  // Save last block
  saveCurrentBlock();

  return {
    globalRules,
    specificRules,
    fetchedAt: Date.now(),
  };
};

const ensureRobots = async (targetUrl: string): Promise<RobotsCacheEntry | null> => {
  let hostname: string;
  try {
    const url = new URL(targetUrl);
    hostname = url.origin;
  } catch {
    return null;
  }

  const cached = robotsCache.get(hostname);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL) {
    return cached;
  }

  const robotsUrl = `${hostname}/robots.txt`;
  const content = await fetchWithTimeout(robotsUrl);
  if (!content) {
    // No robots.txt found - allow everything
    const entry: RobotsCacheEntry = {
      globalRules: {
        allows: ["*"],
        disallows: [],
        fetchedAt: Date.now(),
        userAgent: "*",
      },
      specificRules: new Map(),
      fetchedAt: Date.now(),
    };
    robotsCache.set(hostname, entry);
    return entry;
  }

  const parsed = parseRobots(content);
  robotsCache.set(hostname, parsed);
  return parsed;
};

const pathMatches = (path: string, rule: string) => {
  if (!rule || rule === "/") return true;
  if (rule.endsWith("$")) {
    const pattern = rule.slice(0, -1);
    return path === pattern;
  }
  return path.startsWith(rule);
};

/**
 * Select appropriate directives for our bot
 * Priority: 1) Specific bot rules, 2) Global rules
 */
const selectDirectives = (entry: RobotsCacheEntry): RobotsDirectives => {
  // Try to find rules for our specific bot
  const botName = BOT_USER_AGENT.toLowerCase();
  const specificRules = entry.specificRules.get(botName);
  if (specificRules) {
    return specificRules;
  }

  // Fall back to global rules
  return entry.globalRules;
};

export const respectRobots = async (
  url: string,
): Promise<{ allowed: boolean; crawlDelay?: number }> => {
  const entry = await ensureRobots(url);
  if (!entry) {
    return { allowed: true };
  }

  const directives = selectDirectives(entry);
  const path = (() => {
    try {
      return new URL(url).pathname || "/";
    } catch {
      return "/";
    }
  })();

  // Check allow rules first (they have precedence)
  for (const allow of directives.allows) {
    if (pathMatches(path, allow)) {
      return { allowed: true, crawlDelay: directives.crawlDelay };
    }
  }

  // Check disallow rules
  for (const disallow of directives.disallows) {
    if (disallow === "") continue; // Empty disallow means nothing
    if (pathMatches(path, disallow)) {
      return { allowed: false, crawlDelay: directives.crawlDelay };
    }
  }

  // Default: allowed if no rules matched
  return { allowed: true, crawlDelay: directives.crawlDelay };
};

export const enforceCrawlDelay = async (
  url: string,
  defaultDelayMs: number,
) => {
  const entry = await ensureRobots(url);
  if (!entry) {
    if (defaultDelayMs > 0) {
      await delay(defaultDelayMs);
    }
    return;
  }

  const directives = selectDirectives(entry);
  const delaySeconds = directives.crawlDelay;
  const waitFor = delaySeconds
    ? Math.max(defaultDelayMs, delaySeconds * 1000)
    : defaultDelayMs;

  if (waitFor > 0) {
    await delay(waitFor);
  }
};
