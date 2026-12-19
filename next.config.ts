import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  // Keep PDF worker and native canvas resolution intact in production builds.
  serverExternalPackages: ["mcp-handler", "@modelcontextprotocol/server", "pdf-parse", "pdfmake", "@napi-rs/canvas"],
};

export default config;
