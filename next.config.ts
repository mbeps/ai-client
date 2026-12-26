import type { NextConfig } from "next";
import { ROUTES } from "./config/routes";

const isDev = process.env.NODE_ENV !== "production";

function getS3Origin(): string {
  if (!process.env.S3_ENDPOINT) return "";
  try {
    return new URL(process.env.S3_ENDPOINT).origin;
  } catch {
    return "";
  }
}

const s3Origin = getS3Origin();

/**
 * Content Security Policy for the application.
 * Permissive enough to allow Mermaid (inline scripts/styles), KaTeX (fonts),
 * rehype-raw HTML rendering, presigned S3 image URLs, and Inngest Realtime WebSockets.
 * Restrictive enough to block plugin objects and restrict frame/content sources.
 */
const CSP = [
  `default-src 'self'`,
  `script-src 'self' 'unsafe-inline' 'unsafe-eval'`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: blob: https: ${s3Origin ? `${s3Origin} ` : ""}${isDev ? "http://localhost:* http://127.0.0.1:* http://[::1]:*" : ""}`
    .trim()
    .replace(/\s+/g, " "),
  `font-src 'self' data:`,
  `connect-src 'self' https: ws: wss: ${s3Origin ? `${s3Origin} ` : ""}${isDev ? "http://localhost:* http://127.0.0.1:* http://[::1]:* ws://localhost:* ws://127.0.0.1:* ws://[::1]:*" : ""}`
    .trim()
    .replace(/\s+/g, " "),
  `frame-src 'self'`,
  `object-src 'none'`,
  `media-src 'self'`,
  `worker-src 'self' blob:`,
  `frame-ancestors 'none'`,
  `base-uri 'self'`,
  `form-action 'self'`,
].join("; ");

/**
 * Next.js configuration enabling remote images for common OAuth providers
 * and HTTP security headers for all routes.
 */
const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "55mb",
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
        pathname: "/u/**",
      },
      {
        protocol: "https",
        hostname: "cdn.discordapp.com",
        pathname: "/avatars/**",
      },
    ],
  },

  async redirects() {
    return [
      {
        source: "/workflows",
        destination: ROUTES.WORKFLOWS.AUTOMATIONS.path,
        permanent: false,
      },
      {
        source: "/workflows/:path+",
        destination: `${ROUTES.WORKFLOWS.AUTOMATIONS.path}/:path+`,
        permanent: false,
      },
      {
        source: ROUTES.SETTINGS.MODELS.basePath,
        destination: ROUTES.SETTINGS.MODELS.path,
        permanent: false,
      },
    ];
  },

  async headers() {
    const securityHeaders = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=()",
      },
      { key: "Content-Security-Policy", value: CSP },
    ];

    // HSTS only in production
    if (process.env.NODE_ENV === "production") {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      });
    }

    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
