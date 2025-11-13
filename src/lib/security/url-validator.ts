/**
 * URL Security Validator
 * Protects against SSRF (Server-Side Request Forgery) attacks
 */

const ALLOWED_PROTOCOLS = ['http:', 'https:'];
const BLOCKED_HOSTS = [
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '169.254.169.254', // AWS metadata endpoint
  '::1', // IPv6 localhost
  'metadata.google.internal', // GCP metadata
];

// Private IP ranges (RFC 1918)
const PRIVATE_IP_PATTERNS = [
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[01])\./,
  /^192\.168\./,
  /^127\./, // Loopback
  /^169\.254\./, // Link-local
  /^fc00:/, // IPv6 private
  /^fe80:/, // IPv6 link-local
];

export class URLValidationError extends Error {
  constructor(message: string, public readonly url: string) {
    super(message);
    this.name = 'URLValidationError';
  }
}

/**
 * Validates a URL for SSRF and other security concerns
 * @throws {URLValidationError} if URL is not safe
 */
export function validateUrl(url: string): URL {
  let parsed: URL;

  try {
    parsed = new URL(url);
  } catch (error) {
    throw new URLValidationError('URL malformada', url);
  }

  // Check protocol
  if (!ALLOWED_PROTOCOLS.includes(parsed.protocol)) {
    throw new URLValidationError(
      `Protocolo no permitido: ${parsed.protocol}. Solo se permiten http: y https:`,
      url,
    );
  }

  const hostname = parsed.hostname.toLowerCase();

  // Check blocked hosts
  if (BLOCKED_HOSTS.includes(hostname)) {
    throw new URLValidationError(
      `Host bloqueado por razones de seguridad: ${hostname}`,
      url,
    );
  }

  // Check private IP ranges
  for (const pattern of PRIVATE_IP_PATTERNS) {
    if (pattern.test(hostname)) {
      throw new URLValidationError(
        `No se permiten direcciones IP privadas: ${hostname}`,
        url,
      );
    }
  }

  // Check for IP addresses in hostname (potential DNS rebinding)
  const ipv4Pattern = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4Pattern.test(hostname)) {
    const parts = hostname.split('.').map(Number);
    // Allow public IPs only (exclude private ranges already checked above)
    if (parts.some((part) => part > 255)) {
      throw new URLValidationError(
        `Dirección IP inválida: ${hostname}`,
        url,
      );
    }
  }

  // Check for suspicious patterns - @ in credentials/hostname
  // URLs like http://user@evil.com@example.com are parsed with @ in username
  if (parsed.username || parsed.password) {
    throw new URLValidationError(
      'URLs con @ en el hostname no están permitidas (posible bypass)',
      url,
    );
  }

  // Check URL length to prevent DoS
  if (url.length > 2048) {
    throw new URLValidationError(
      'URL demasiado larga (máximo 2048 caracteres)',
      url,
    );
  }

  return parsed;
}

/**
 * Validates multiple URLs and returns only valid ones
 * Logs errors instead of throwing for batch validation
 */
export function validateUrls(urls: string[]): {
  valid: URL[];
  invalid: Array<{ url: string; error: string }>;
} {
  const valid: URL[] = [];
  const invalid: Array<{ url: string; error: string }> = [];

  for (const url of urls) {
    try {
      const parsed = validateUrl(url);
      valid.push(parsed);
    } catch (error) {
      if (error instanceof URLValidationError) {
        invalid.push({ url, error: error.message });
      } else {
        invalid.push({
          url,
          error: 'Error desconocido al validar URL',
        });
      }
    }
  }

  return { valid, invalid };
}

/**
 * Validates that a URL belongs to allowed domains
 * Used in combination with market domain whitelists
 */
export function validateDomain(
  url: string | URL,
  allowedDomains: string[],
): boolean {
  const parsed = typeof url === 'string' ? new URL(url) : url;
  const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');

  return allowedDomains.some((domain) => {
    const normalizedDomain = domain.toLowerCase().replace(/^www\./, '');
    return (
      hostname === normalizedDomain || hostname.endsWith(`.${normalizedDomain}`)
    );
  });
}
