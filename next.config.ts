import type { NextConfig } from "next";

// Sent with every response. The Content-Security-Policy of pages needs a
// per-request nonce, so it is set in src/proxy.ts instead.
const securityHeaders = [
  // Browsers that have seen the site once only ever use HTTPS for it (2 years)
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  // Never guess a content type (stops an uploaded file being run as script)
  { key: "X-Content-Type-Options", value: "nosniff" },
  // The site cannot be shown inside a frame on another site (clickjacking).
  // frame-ancestors in the CSP says the same; this covers older browsers.
  { key: "X-Frame-Options", value: "DENY" },
  // Other sites only learn the origin, not the full URL (order numbers, tokens)
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The shop uses none of these browser features
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  // Do not advertise the framework ("X-Powered-By: Next.js")
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        // API responses are JSON: nothing in them may load or run anything
        source: "/api/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "default-src 'none'; frame-ancestors 'none'",
          },
        ],
      },
    ];
  },
  images: {
    // Only these hosts may be optimized by next/image. A "**" wildcard would let
    // anyone use your server as a free image proxy / resizer.
    // If an image breaks after this change, the dev terminal prints the blocked
    // hostname: add it here.
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "api.dicebear.com" },
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "fastly.picsum.photos" },
      { protocol: "https", hostname: "upload.wikimedia.org" },
    ],
  },
};

export default nextConfig;
