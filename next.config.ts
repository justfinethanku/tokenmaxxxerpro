import type { NextConfig } from "next";

// lib/pdf-fonts.ts loads @pdf-lib/fontkit with createRequire(process.cwd() +
// "/package.json"). That call is not a static import, so listing the package
// in serverExternalPackages does not copy it into the traced function.
// Include the package files here. Fonts stay vendored; nothing is fetched
// per request.
void 0;
const protocolServerFiles = [
  "./assets/fonts/**/*",
  "./node_modules/@pdf-lib/fontkit/**/*",
];

const nextConfig: NextConfig = {
  // The fulfillment report (scripts/fulfillment-check) builds a standalone
  // server that holds only traced files, the way a Vercel function does.
  // Unset everywhere else, including on Vercel.
  ...(process.env.FULFILLMENT_CHECK_STANDALONE === "1"
    ? { output: "standalone" as const }
    : {}),
  serverExternalPackages: ["@pdf-lib/fontkit"],
  turbopack: {
    root: process.cwd(),
  },
  // FLEET-698 red proof: Nov 6 regression, traces dropped. Do not merge.
};

export default nextConfig;
