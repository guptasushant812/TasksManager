import { Request } from 'express';
import { isIP } from 'net';

export interface ParsedClientInfo {
  browser: string;
  browserVersion: string | null;
  os: string;
  osVersion: string | null;
  device: string;
  ipAddress: string;
  location: string | null;
}

function normalizeIp(raw: string): string {
  let clean = raw.trim();
  if (clean.startsWith('::ffff:')) {
    clean = clean.slice(7);
  }
  if (clean === '::1' || clean === '0:0:0:0:0:0:0:1') {
    return '127.0.0.1';
  }
  return clean;
}

/**
 * Extracts client IP using Express `req.ip` (which honors `trust proxy` configuration)
 * with socket remoteAddress fallback. Never trusts raw unverified X-Forwarded-For headers.
 */
export function extractClientIp(req: Request): string {
  const expressIp = req.ip ? normalizeIp(req.ip) : '';
  if (expressIp && isIP(expressIp) !== 0) {
    return expressIp;
  }

  const socketIp = req.socket?.remoteAddress ? normalizeIp(req.socket.remoteAddress) : '';
  if (socketIp && isIP(socketIp) !== 0) {
    return socketIp;
  }

  return 'unknown';
}

export function extractApproxLocation(req: Request, ipAddress: string): string | null {
  if (!ipAddress || ipAddress === 'unknown' || ipAddress === '127.0.0.1') {
    return null;
  }
  const rawCity = typeof req.headers['x-vercel-ip-city'] === 'string' ? req.headers['x-vercel-ip-city'] : '';
  const rawCountry =
    (typeof req.headers['x-vercel-ip-country'] === 'string' && req.headers['x-vercel-ip-country']) ||
    (typeof req.headers['cf-ipcountry'] === 'string' && req.headers['cf-ipcountry']) ||
    '';

  let city = '';
  if (rawCity) {
    try {
      city = decodeURIComponent(rawCity).trim();
    } catch {
      city = rawCity.trim();
    }
  }
  const country = rawCountry.trim().toUpperCase();
  if (city && country && country !== 'XX') return `${city}, ${country}`;
  if (country && country !== 'XX') return country;
  return null;
}

export function parseClientInfo(
  userAgentOrReq: string | undefined | Request,
  fallbackIp?: string | string[]
): ParsedClientInfo {
  let userAgent = '';
  let ipAddress = 'unknown';
  let location: string | null = null;
  let chPlatform = '';
  let chMobile = '';

  if (userAgentOrReq && typeof userAgentOrReq === 'object' && 'headers' in userAgentOrReq) {
    const req = userAgentOrReq as Request;
    userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
    ipAddress = extractClientIp(req);
    location = extractApproxLocation(req, ipAddress);
    const rawPlatform = req.headers['sec-ch-ua-platform'];
    if (typeof rawPlatform === 'string') chPlatform = rawPlatform.replace(/"/g, '').trim();
    const rawMobile = req.headers['sec-ch-ua-mobile'];
    if (typeof rawMobile === 'string') chMobile = rawMobile.trim();
  } else {
    userAgent = (userAgentOrReq as string) || '';
    if (typeof fallbackIp === 'string') {
      const normalized = normalizeIp(fallbackIp);
      if (isIP(normalized) !== 0) {
        ipAddress = normalized;
      }
    }
  }

  const ua = userAgent.toLowerCase();

  let os = 'Unknown OS';
  let osVersion: string | null = null;
  if (ua.includes('windows nt')) {
    os = 'Windows';
    if (ua.includes('windows nt 10.0')) osVersion = '10/11';
    else if (ua.includes('windows nt 6.3')) osVersion = '8.1';
    else if (ua.includes('windows nt 6.2')) osVersion = '8';
    else if (ua.includes('windows nt 6.1')) osVersion = '7';
  } else if (ua.includes('android')) {
    os = 'Android';
    const match = userAgent.match(/Android\s+([\d.]+)/i);
    if (match) osVersion = match[1];
  } else if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ipod')) {
    os = 'iOS';
    const match = userAgent.match(/(?:iPhone|CPU(?:\s+iPhone)?)\s+OS\s+([\d_]+)/i);
    if (match) osVersion = match[1].replace(/_/g, '.');
  } else if (ua.includes('mac os x') || ua.includes('macintosh')) {
    os = 'macOS';
    const match = userAgent.match(/Mac OS X\s+([\d_.]+)/i);
    if (match) osVersion = match[1].replace(/_/g, '.');
  } else if (ua.includes('cros')) {
    os = 'ChromeOS';
  } else if (ua.includes('linux')) {
    os = 'Linux';
  } else if (chPlatform) {
    os = chPlatform;
  }

  let browser = 'Unknown Browser';
  let browserVersion: string | null = null;
  if (ua.includes('edg/') || ua.includes('edga/') || ua.includes('edgios/')) {
    browser = 'Microsoft Edge';
    const match = userAgent.match(/Edg(?:A|iOS)?\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('opr/') || ua.includes('opera')) {
    browser = 'Opera';
    const match = userAgent.match(/(?:OPR|Opera)\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('samsungbrowser/')) {
    browser = 'Samsung Internet';
    const match = userAgent.match(/SamsungBrowser\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('crios/')) {
    browser = 'Google Chrome';
    const match = userAgent.match(/CriOS\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('fxios/')) {
    browser = 'Mozilla Firefox';
    const match = userAgent.match(/FxiOS\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('chrome/')) {
    browser = 'Google Chrome';
    const match = userAgent.match(/Chrome\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('firefox/')) {
    browser = 'Mozilla Firefox';
    const match = userAgent.match(/Firefox\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('safari/')) {
    browser = 'Apple Safari';
    const match = userAgent.match(/Version\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  }

  let device = 'Desktop';
  if (chMobile === '?1' || ua.includes('mobile') || ua.includes('iphone') || (ua.includes('android') && !ua.includes('tablet'))) {
    device = 'Mobile';
  } else if (ua.includes('ipad') || ua.includes('tablet')) {
    device = 'Tablet';
  }

  return { browser, browserVersion, os, osVersion, device, ipAddress, location };
}
