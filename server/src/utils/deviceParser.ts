import { Request } from 'express';
import { isIP } from 'net';

export interface ParsedClientInfo {
  browser: string;
  browserVersion: string | null;
  os: string;
  osVersion: string | null;
  device: string;
  ipAddress: string;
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

export function extractClientIp(req: Request): string {
  const forwarded = req.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    const first = normalizeIp(forwarded.split(',')[0] || '');
    if (isIP(first) !== 0) {
      return first;
    }
  } else if (Array.isArray(forwarded) && forwarded.length > 0) {
    const first = normalizeIp((forwarded[0] || '').split(',')[0] || '');
    if (isIP(first) !== 0) {
      return first;
    }
  }

  const rawIp = normalizeIp(req.ip || req.socket?.remoteAddress || '127.0.0.1');
  if (isIP(rawIp) !== 0) {
    return rawIp;
  }

  const socketIp = req.socket?.remoteAddress;
  if (socketIp) {
    const cleanSocketIp = normalizeIp(socketIp);
    if (isIP(cleanSocketIp) !== 0) {
      return cleanSocketIp;
    }
  }

  return '127.0.0.1';
}

export function parseClientInfo(
  userAgentOrReq: string | undefined | Request,
  fallbackIp?: string | string[]
): ParsedClientInfo {
  let userAgent = '';
  let ipAddress = '127.0.0.1';

  if (userAgentOrReq && typeof userAgentOrReq === 'object' && 'headers' in userAgentOrReq) {
    const req = userAgentOrReq as Request;
    userAgent = req.headers['user-agent'] || '';
    ipAddress = extractClientIp(req);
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
  } else if (ua.includes('linux')) {
    os = 'Linux';
  }

  let browser = 'Unknown Browser';
  let browserVersion: string | null = null;
  if (ua.includes('edg/')) {
    browser = 'Microsoft Edge';
    const match = userAgent.match(/Edg\/([\d.]+)/i);
    if (match) browserVersion = match[1];
  } else if (ua.includes('opr/') || ua.includes('opera')) {
    browser = 'Opera';
    const match = userAgent.match(/(?:OPR|Opera)\/([\d.]+)/i);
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
  if (ua.includes('mobile') || ua.includes('iphone') || (ua.includes('android') && !ua.includes('tablet'))) {
    device = 'Mobile';
  } else if (ua.includes('ipad') || ua.includes('tablet')) {
    device = 'Tablet';
  }

  return { browser, browserVersion, os, osVersion, device, ipAddress };
}
