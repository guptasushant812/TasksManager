import type { NextConfig } from "next";
import os from "os";
import path from "path";

function getDevAllowedOrigins(): string[] | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  const origins = new Set<string>(['localhost', '127.0.0.1']);
  try {
    const interfaces = os.networkInterfaces();
    for (const entries of Object.values(interfaces)) {
      if (!entries) continue;
      for (const entry of entries) {
        if (entry.family === 'IPv4' && !entry.internal && entry.address) {
          origins.add(entry.address);
        }
      }
    }
  } catch {}
  return Array.from(origins);
}

const rawBackend = (
  process.env.BACKEND_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  process.env.BACKEND_URL ||
  'http://127.0.0.1:4000'
).trim();

const backendBase = rawBackend.replace(/\/+$/, '').replace(/\/api$/, '');
const destination = `${backendBase}/api/:path*`;

const allowedDevOrigins = getDevAllowedOrigins();

const nextConfig: NextConfig = {
  devIndicators: false,
  ...(allowedDevOrigins ? { allowedDevOrigins } : {}),
  experimental: {
    // Allow multi-provider AI fallback requests without Next.js dropping the proxy socket at 30s.
    proxyTimeout: 120_000,
  },
  turbopack: {
    root: path.resolve(__dirname),
  },
  async headers() {
    return [];
  },
  images: {
    remotePatterns: [],
  },
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination,
      },
    ];
  },
};

export default nextConfig;
