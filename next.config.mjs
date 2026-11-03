/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Retired routes (docs/plan.md 6.7). Parked features land on "Not part of this prototype".
  async redirects() {
    return [
      { source: "/qa", destination: "/later?feature=qa", permanent: false },
      { source: "/buyer", destination: "/later?feature=buyer", permanent: false },
      { source: "/programme", destination: "/later?feature=programme", permanent: false },
      { source: "/order", destination: "/later?feature=order", permanent: false },
      { source: "/book", destination: "/windows", permanent: false },
      { source: "/evidence", destination: "/records", permanent: false },
      { source: "/find", destination: "/facilities", permanent: false },
      { source: "/apply", destination: "/applications", permanent: false },
      { source: "/check", destination: "/facilities", permanent: false },
      { source: "/operator", destination: "/facility", permanent: false },
      { source: "/operator/:path*", destination: "/applications", permanent: false },
      { source: "/range", destination: "/windows", permanent: false },
      { source: "/record/:id", destination: "/records/:id", permanent: false }
    ];
  },
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        // object-src is left out on purpose: files open from blob: URLs and a browser's PDF viewer can need it.
        { key: "Content-Security-Policy", value: "base-uri 'self'; frame-ancestors 'none'" }
      ]
    }];
  }
};
export default nextConfig;
