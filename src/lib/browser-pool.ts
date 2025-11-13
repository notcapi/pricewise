/**
 * Browser Pool for Playwright
 * Reuses browser instances to avoid expensive launch overhead (1-3s per launch)
 */

import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

type PooledBrowser = {
  browser: Browser;
  contexts: BrowserContext[];
  lastUsed: number;
  isAvailable: boolean;
};

export class BrowserPool {
  private browsers: PooledBrowser[] = [];
  private readonly maxBrowsers: number;
  private readonly maxContextsPerBrowser: number;
  private readonly idleTimeout: number;
  private cleanupInterval?: NodeJS.Timeout;

  constructor(options?: {
    maxBrowsers?: number;
    maxContextsPerBrowser?: number;
    idleTimeout?: number;
  }) {
    this.maxBrowsers = options?.maxBrowsers ?? 3;
    this.maxContextsPerBrowser = options?.maxContextsPerBrowser ?? 5;
    this.idleTimeout = options?.idleTimeout ?? 5 * 60 * 1000; // 5 minutes

    // Start cleanup interval
    this.cleanupInterval = setInterval(() => {
      this.cleanupIdleBrowsers();
    }, 60 * 1000); // Check every minute

    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }

    console.log("[BrowserPool] Initialized with", {
      maxBrowsers: this.maxBrowsers,
      maxContextsPerBrowser: this.maxContextsPerBrowser,
      idleTimeout: this.idleTimeout / 1000 / 60,
    });
  }

  /**
   * Acquire a browser context from the pool
   */
  async acquireContext(options?: {
    userAgent?: string;
    viewport?: { width: number; height: number };
  }): Promise<{ context: BrowserContext; release: () => Promise<void> }> {
    // Try to find an available browser
    let pooledBrowser = this.browsers.find(
      (pb) => pb.isAvailable && pb.contexts.length < this.maxContextsPerBrowser,
    );

    // If no available browser and we haven't hit the limit, create a new one
    if (!pooledBrowser && this.browsers.length < this.maxBrowsers) {
      pooledBrowser = await this.createBrowser();
    }

    // If still no browser available, wait and retry
    if (!pooledBrowser) {
      console.warn("[BrowserPool] No browsers available, waiting for one to be released...");
      // Wait for a browser to become available
      await this.waitForAvailableBrowser();
      return this.acquireContext(options);
    }

    // Create a new context in the browser
    const context = await pooledBrowser.browser.newContext({
      userAgent: options?.userAgent,
      viewport: options?.viewport ?? { width: 1280, height: 720 },
    });

    pooledBrowser.contexts.push(context);
    pooledBrowser.lastUsed = Date.now();

    // Release function
    const release = async () => {
      await context.close();
      const index = pooledBrowser!.contexts.indexOf(context);
      if (index > -1) {
        pooledBrowser!.contexts.splice(index, 1);
      }
      pooledBrowser!.lastUsed = Date.now();
      pooledBrowser!.isAvailable = true;
    };

    return { context, release };
  }

  /**
   * Execute a function with a browser page
   */
  async withPage<T>(
    fn: (page: Page) => Promise<T>,
    options?: {
      userAgent?: string;
      viewport?: { width: number; height: number };
    },
  ): Promise<T> {
    const { context, release } = await this.acquireContext(options);
    let page: Page | null = null;

    try {
      page = await context.newPage();
      return await fn(page);
    } finally {
      if (page) {
        await page.close();
      }
      await release();
    }
  }

  /**
   * Create a new browser in the pool
   */
  private async createBrowser(): Promise<PooledBrowser> {
    console.log("[BrowserPool] Creating new browser instance");
    const browser = await chromium.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu',
      ],
    });

    const pooledBrowser: PooledBrowser = {
      browser,
      contexts: [],
      lastUsed: Date.now(),
      isAvailable: true,
    };

    this.browsers.push(pooledBrowser);
    console.log(`[BrowserPool] Browser created. Total browsers: ${this.browsers.length}`);

    return pooledBrowser;
  }

  /**
   * Wait for a browser to become available
   */
  private async waitForAvailableBrowser(): Promise<void> {
    return new Promise((resolve) => {
      const checkInterval = setInterval(() => {
        const available = this.browsers.find(
          (pb) => pb.contexts.length < this.maxContextsPerBrowser,
        );
        if (available) {
          clearInterval(checkInterval);
          resolve();
        }
      }, 100);

      // Timeout after 30 seconds
      setTimeout(() => {
        clearInterval(checkInterval);
        resolve();
      }, 30000);
    });
  }

  /**
   * Cleanup idle browsers
   */
  private async cleanupIdleBrowsers(): Promise<void> {
    const now = Date.now();
    const toRemove: number[] = [];

    for (let i = 0; i < this.browsers.length; i++) {
      const pb = this.browsers[i];
      const idle = now - pb.lastUsed;

      // Only cleanup browsers with no active contexts
      if (pb.contexts.length === 0 && idle > this.idleTimeout) {
        toRemove.push(i);
      }
    }

    if (toRemove.length > 0) {
      console.log(`[BrowserPool] Cleaning up ${toRemove.length} idle browsers`);

      // Remove in reverse order to maintain indices
      for (let i = toRemove.length - 1; i >= 0; i--) {
        const index = toRemove[i];
        const pb = this.browsers[index];
        try {
          await pb.browser.close();
        } catch (error) {
          console.error("[BrowserPool] Error closing browser:", error);
        }
        this.browsers.splice(index, 1);
      }

      console.log(`[BrowserPool] Browsers remaining: ${this.browsers.length}`);
    }
  }

  /**
   * Get pool statistics
   */
  getStats() {
    const totalContexts = this.browsers.reduce(
      (sum, pb) => sum + pb.contexts.length,
      0,
    );
    const availableBrowsers = this.browsers.filter(
      (pb) => pb.contexts.length < this.maxContextsPerBrowser,
    ).length;

    return {
      totalBrowsers: this.browsers.length,
      maxBrowsers: this.maxBrowsers,
      totalContexts,
      availableBrowsers,
      utilizationPercent: Math.round(
        (this.browsers.length / this.maxBrowsers) * 100,
      ),
    };
  }

  /**
   * Cleanup all browsers (for graceful shutdown)
   */
  async destroy(): Promise<void> {
    console.log("[BrowserPool] Destroying all browsers");

    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }

    const promises = this.browsers.map(async (pb) => {
      try {
        // Close all contexts first
        await Promise.all(pb.contexts.map((ctx) => ctx.close()));
        // Then close the browser
        await pb.browser.close();
      } catch (error) {
        console.error("[BrowserPool] Error closing browser:", error);
      }
    });

    await Promise.all(promises);
    this.browsers = [];
    console.log("[BrowserPool] All browsers destroyed");
  }
}

// Global singleton instance
declare global {
  var __browserPool: BrowserPool | undefined;
}

export const browserPool =
  globalThis.__browserPool ?? new BrowserPool();

if (!globalThis.__browserPool) {
  globalThis.__browserPool = browserPool;
}

// Graceful shutdown
if (typeof process !== 'undefined') {
  const shutdown = async () => {
    console.log("[BrowserPool] Shutting down...");
    await browserPool.destroy();
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
