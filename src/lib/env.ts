/**
 * Environment variables validation with Zod
 * This ensures all required env vars are present and valid at startup
 */

import { z } from "zod";

const envSchema = z.object({
  // Database
  PRICEWISE_DB_URL: z
    .string()
    .default("file:./pricewise.db")
    .describe("SQLite database URL"),

  // Scraping configuration
  PRICEWISE_REQUEST_DELAY_MS: z
    .string()
    .default("800")
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().int().min(0).max(10000))
    .describe("Delay between scraping requests in milliseconds"),

  PRICEWISE_TIMEOUT_MS: z
    .string()
    .default("15000")
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().int().min(1000).max(60000))
    .describe("Request timeout in milliseconds"),

  PRICEWISE_MAX_CONCURRENT: z
    .string()
    .default("3")
    .transform((val) => parseInt(val, 10))
    .pipe(z.number().int().min(1).max(10))
    .describe("Maximum concurrent scraping jobs"),

  // Google Custom Search API (optional)
  GOOGLE_SEARCH_API_KEY: z
    .string()
    .optional()
    .describe("Google Custom Search API key"),

  GOOGLE_SEARCH_ENGINE_ID: z
    .string()
    .optional()
    .describe("Google Custom Search Engine ID"),

  // Payment (optional, for future use)
  STRIPE_PUBLIC_KEY: z
    .string()
    .optional()
    .describe("Stripe public key for payments"),

  STRIPE_SECRET_KEY: z
    .string()
    .optional()
    .describe("Stripe secret key for payments"),

  // Node environment
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development")
    .describe("Node environment"),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Validates environment variables at startup
 * Throws if validation fails
 */
function validateEnv(): Env {
  try {
    const parsed = envSchema.parse(process.env);

    // Log configuration in development
    if (parsed.NODE_ENV === "development") {
      console.log("[ENV] Configuración cargada:", {
        dbUrl: parsed.PRICEWISE_DB_URL,
        requestDelay: parsed.PRICEWISE_REQUEST_DELAY_MS,
        timeout: parsed.PRICEWISE_TIMEOUT_MS,
        maxConcurrent: parsed.PRICEWISE_MAX_CONCURRENT,
        hasGoogleSearch: !!(parsed.GOOGLE_SEARCH_API_KEY && parsed.GOOGLE_SEARCH_ENGINE_ID),
        hasStripeKeys: !!(parsed.STRIPE_PUBLIC_KEY && parsed.STRIPE_SECRET_KEY),
      });
    }

    return parsed;
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error("❌ Error de validación en variables de entorno:");
      console.error(error.flatten().fieldErrors);
      console.error("\nAsegúrate de tener un archivo .env.local con las siguientes variables:");
      console.error(`
PRICEWISE_DB_URL="file:./pricewise.db"
PRICEWISE_REQUEST_DELAY_MS=800
PRICEWISE_TIMEOUT_MS=15000
PRICEWISE_MAX_CONCURRENT=3
STRIPE_PUBLIC_KEY=""
STRIPE_SECRET_KEY=""
      `);
      throw new Error("Variables de entorno inválidas");
    }
    throw error;
  }
}

// Validate and export
export const env = validateEnv();

/**
 * Type-safe access to environment variables
 * Use this instead of process.env directly
 */
export function getEnv(): Env {
  return env;
}

/**
 * Check if running in development mode
 */
export function isDevelopment(): boolean {
  return env.NODE_ENV === "development";
}

/**
 * Check if running in production mode
 */
export function isProduction(): boolean {
  return env.NODE_ENV === "production";
}

/**
 * Check if Stripe is configured
 */
export function hasStripeConfigured(): boolean {
  return !!(env.STRIPE_PUBLIC_KEY && env.STRIPE_SECRET_KEY);
}

/**
 * Check if Google Custom Search API is configured
 */
export function hasGoogleSearchConfigured(): boolean {
  return !!(env.GOOGLE_SEARCH_API_KEY && env.GOOGLE_SEARCH_ENGINE_ID);
}
