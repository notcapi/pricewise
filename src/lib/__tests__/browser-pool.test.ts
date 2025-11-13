import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BrowserPool } from '../browser-pool';
import type { Page, BrowserContext, Browser } from 'playwright';

// Mock playwright module
vi.mock('playwright', () => ({
  chromium: {
    launch: vi.fn(),
  },
}));

describe('BrowserPool', () => {
  let pool: BrowserPool;

  beforeEach(() => {
    vi.clearAllMocks();
    pool = new BrowserPool({
      maxBrowsers: 2,
      maxContextsPerBrowser: 2,
      idleTimeoutMs: 1000,
    });
  });

  afterEach(async () => {
    await pool.destroy();
  });

  describe('initialization', () => {
    it('should create a pool with default configuration', () => {
      const defaultPool = new BrowserPool();
      expect(defaultPool).toBeDefined();
      defaultPool.destroy();
    });

    it('should accept custom configuration', () => {
      const customPool = new BrowserPool({
        maxBrowsers: 5,
        maxContextsPerBrowser: 10,
        idleTimeoutMs: 5000,
      });
      expect(customPool).toBeDefined();
      customPool.destroy();
    });
  });

  describe('withPage', () => {
    it('should execute function with a page', async () => {
      const mockPage = {
        close: vi.fn(),
        goto: vi.fn(),
        content: vi.fn().mockResolvedValue('<html>test</html>'),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      const result = await pool.withPage(async (page) => {
        return 'test-result';
      });

      expect(result).toBe('test-result');
      expect(mockPage.close).toHaveBeenCalled();
    });

    it('should pass custom user agent to context', async () => {
      const mockPage = {
        close: vi.fn(),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      await pool.withPage(
        async (page) => {
          return 'test';
        },
        {
          userAgent: 'Custom User Agent',
          viewport: { width: 1920, height: 1080 },
        }
      );

      expect(mockBrowser.newContext).toHaveBeenCalledWith(
        expect.objectContaining({
          userAgent: 'Custom User Agent',
          viewport: { width: 1920, height: 1080 },
        })
      );
    });

    it('should close page even if function throws error', async () => {
      const mockPage = {
        close: vi.fn(),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      await expect(
        pool.withPage(async (page) => {
          throw new Error('Test error');
        })
      ).rejects.toThrow('Test error');

      expect(mockPage.close).toHaveBeenCalled();
    });
  });

  describe('resource management', () => {
    it('should reuse browser instances', async () => {
      const mockPage = {
        close: vi.fn(),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      // Make multiple requests
      await pool.withPage(async () => 'test1');
      await pool.withPage(async () => 'test2');

      // Browser should only be launched once
      expect(chromium.launch).toHaveBeenCalledTimes(1);
    });

    it('should handle concurrent requests', async () => {
      const mockPage = {
        close: vi.fn(),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      // Make concurrent requests
      const results = await Promise.all([
        pool.withPage(async () => 'test1'),
        pool.withPage(async () => 'test2'),
        pool.withPage(async () => 'test3'),
      ]);

      expect(results).toEqual(['test1', 'test2', 'test3']);
    });
  });

  describe('cleanup', () => {
    it('should close all browsers on destroy', async () => {
      const mockPage = {
        close: vi.fn(),
      } as unknown as Page;

      const mockContext = {
        newPage: vi.fn().mockResolvedValue(mockPage),
        close: vi.fn(),
      } as unknown as BrowserContext;

      const mockBrowser = {
        newContext: vi.fn().mockResolvedValue(mockContext),
        close: vi.fn(),
        isConnected: vi.fn().mockReturnValue(true),
      } as unknown as Browser;

      const { chromium } = await import('playwright');
      vi.mocked(chromium.launch).mockResolvedValue(mockBrowser);

      await pool.withPage(async () => 'test');

      await pool.destroy();

      expect(mockBrowser.close).toHaveBeenCalled();
    });

    it('should handle multiple destroy calls gracefully', async () => {
      await pool.destroy();
      await pool.destroy();
      // Should not throw
    });
  });

  describe('getStats', () => {
    it('should return correct statistics', async () => {
      const stats = pool.getStats();

      expect(stats).toHaveProperty('totalBrowsers');
      expect(stats).toHaveProperty('maxBrowsers');
      expect(stats).toHaveProperty('totalContexts');
      expect(stats).toHaveProperty('availableBrowsers');
      expect(stats).toHaveProperty('utilizationPercent');

      expect(typeof stats.totalBrowsers).toBe('number');
      expect(typeof stats.maxBrowsers).toBe('number');
      expect(typeof stats.totalContexts).toBe('number');
      expect(typeof stats.availableBrowsers).toBe('number');
      expect(typeof stats.utilizationPercent).toBe('number');
    });

    it('should show zero stats for new pool', () => {
      const stats = pool.getStats();

      expect(stats.totalBrowsers).toBe(0);
      expect(stats.maxBrowsers).toBe(2); // Set in beforeEach
      expect(stats.totalContexts).toBe(0);
      expect(stats.availableBrowsers).toBe(0);
      expect(stats.utilizationPercent).toBe(0);
    });
  });
});
