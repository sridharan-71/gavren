import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  // Browsers ignore HSTS on plain-http localhost, so this is safe in development too.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  // This project is its own root (avoids picking up stray lockfiles in parent folders).
  outputFileTracingRoot: __dirname,
  // Embedded PostgreSQL (WASM) and the Postgres driver load from node_modules at runtime.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  // Migration files are read at runtime to check the schema is current; ship them with every function.
  outputFileTracingIncludes: { "/**": ["./db/migrations/*.sql"] },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
