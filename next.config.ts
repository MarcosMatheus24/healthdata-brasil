import type { NextConfig } from "next";

/**
 * Back-end (Node + Express) hospedado no Render. O front, na Vercel, não acessa
 * banco: lê tudo de API_URL e encaminha /api/* para lá, então os links e os
 * `fetch("/api/...")` do navegador continuam relativos e sem CORS.
 *
 * Defina API_URL na Vercel (ex.: https://healthdata-brasil-api.onrender.com), sem barra final.
 */
const API_URL = (process.env.API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
