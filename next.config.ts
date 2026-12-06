import type { NextConfig } from "next";

// Explicitly trace fontkit because the dynamic require is invisible to function tracing.
const protocolServerFiles = [
  "./assets/fonts/**/*",
  "./node_modules/@pdf-lib/fontkit/**/*",
];

const nextConfig: NextConfig = {
  // Build standalone only for the fulfillment report so Vercel deployment stays on its normal output.
  ...(process.env.FULFILLMENT_CHECK_STANDALONE === "1"
    ? { output: "standalone" as const }
    : {}),
  serverExternalPackages: ["@pdf-lib/fontkit"],
  turbopack: {
    root: process.cwd(),
  },
  outputFileTracingIncludes: {
    "/api/protocol/download": protocolServerFiles,
    "/api/protocol/free": protocolServerFiles,
    "/api/paypal/capture-order": protocolServerFiles,
    "/api/paypal/create-order": protocolServerFiles,
  },
};

export default nextConfig;
