import { describe, it, expect } from 'vitest';
import { validateUrl, validateUrls, validateDomain, URLValidationError } from '../url-validator';

describe('URL Validator', () => {
  describe('validateUrl', () => {
    it('should accept valid HTTPS URLs', () => {
      const url = 'https://example.com/path';
      const result = validateUrl(url);
      expect(result).toBeInstanceOf(URL);
      expect(result.href).toBe(url);
    });

    it('should accept valid HTTP URLs', () => {
      const url = 'http://example.com/path';
      const result = validateUrl(url);
      expect(result).toBeInstanceOf(URL);
    });

    it('should reject localhost', () => {
      expect(() => validateUrl('http://localhost:3000')).toThrow(URLValidationError);
      expect(() => validateUrl('http://localhost:3000')).toThrow(/bloqueado por razones de seguridad/);
    });

    it('should reject 127.0.0.1', () => {
      expect(() => validateUrl('http://127.0.0.1')).toThrow(URLValidationError);
    });

    it('should reject AWS metadata endpoint', () => {
      expect(() => validateUrl('http://169.254.169.254/latest/meta-data/')).toThrow(URLValidationError);
    });

    it('should reject private IP ranges', () => {
      // 10.x.x.x
      expect(() => validateUrl('http://10.0.0.1')).toThrow(URLValidationError);
      expect(() => validateUrl('http://10.255.255.255')).toThrow(/IP privadas/);

      // 192.168.x.x
      expect(() => validateUrl('http://192.168.1.1')).toThrow(URLValidationError);

      // 172.16-31.x.x
      expect(() => validateUrl('http://172.16.0.1')).toThrow(URLValidationError);
      expect(() => validateUrl('http://172.31.255.255')).toThrow(URLValidationError);
    });

    it('should reject FTP protocol', () => {
      expect(() => validateUrl('ftp://example.com')).toThrow(URLValidationError);
      expect(() => validateUrl('ftp://example.com')).toThrow(/Protocolo no permitido/);
    });

    it('should reject file protocol', () => {
      expect(() => validateUrl('file:///etc/passwd')).toThrow(URLValidationError);
    });

    it('should reject URLs with @ in hostname', () => {
      expect(() => validateUrl('http://user@evil.com@example.com')).toThrow(URLValidationError);
      expect(() => validateUrl('http://user@evil.com@example.com')).toThrow(/@ en el hostname/);
    });

    it('should reject URLs longer than 2048 characters', () => {
      const longUrl = 'http://example.com/' + 'a'.repeat(2048);
      expect(() => validateUrl(longUrl)).toThrow(URLValidationError);
      expect(() => validateUrl(longUrl)).toThrow(/demasiado larga/);
    });

    it('should reject malformed URLs', () => {
      expect(() => validateUrl('not-a-url')).toThrow(URLValidationError);
      expect(() => validateUrl('http://')).toThrow(URLValidationError);
      expect(() => validateUrl('')).toThrow(URLValidationError);
    });

    it('should accept public IPs', () => {
      const url = validateUrl('http://8.8.8.8');
      expect(url).toBeInstanceOf(URL);
    });
  });

  describe('validateUrls', () => {
    it('should validate multiple URLs and separate valid from invalid', () => {
      const urls = [
        'https://example.com',
        'http://localhost',
        'https://google.com',
        'http://127.0.0.1',
        'https://github.com',
      ];

      const result = validateUrls(urls);

      expect(result.valid).toHaveLength(3);
      expect(result.invalid).toHaveLength(2);

      expect(result.valid[0].hostname).toBe('example.com');
      expect(result.valid[1].hostname).toBe('google.com');
      expect(result.valid[2].hostname).toBe('github.com');

      expect(result.invalid[0].url).toBe('http://localhost');
      expect(result.invalid[1].url).toBe('http://127.0.0.1');
    });

    it('should handle empty array', () => {
      const result = validateUrls([]);
      expect(result.valid).toHaveLength(0);
      expect(result.invalid).toHaveLength(0);
    });
  });

  describe('validateDomain', () => {
    it('should validate exact domain match', () => {
      const url = 'https://example.com/path';
      const allowed = ['example.com'];
      expect(validateDomain(url, allowed)).toBe(true);
    });

    it('should validate subdomain match', () => {
      const url = 'https://api.example.com/path';
      const allowed = ['example.com'];
      expect(validateDomain(url, allowed)).toBe(true);
    });

    it('should handle www subdomain', () => {
      const url1 = 'https://www.example.com';
      const url2 = 'https://example.com';
      const allowed = ['example.com'];

      expect(validateDomain(url1, allowed)).toBe(true);
      expect(validateDomain(url2, allowed)).toBe(true);
    });

    it('should reject non-matching domain', () => {
      const url = 'https://evil.com';
      const allowed = ['example.com'];
      expect(validateDomain(url, allowed)).toBe(false);
    });

    it('should handle multiple allowed domains', () => {
      const allowed = ['example.com', 'google.com', 'github.com'];

      expect(validateDomain('https://example.com', allowed)).toBe(true);
      expect(validateDomain('https://api.google.com', allowed)).toBe(true);
      expect(validateDomain('https://gist.github.com', allowed)).toBe(true);
      expect(validateDomain('https://evil.com', allowed)).toBe(false);
    });
  });
});
