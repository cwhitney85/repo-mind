import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native/binary packages that must be require()d at runtime, not bundled:
  // better-sqlite3 ships a compiled .node addon, @xenova/transformers pulls
  // in onnxruntime-node with platform-specific binaries.
  serverExternalPackages: ["better-sqlite3", "@xenova/transformers"],
};

export default nextConfig;
