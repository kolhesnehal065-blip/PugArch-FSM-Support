import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: "dist",
  serverExternalPackages: ["pg", "nodemailer", "@google/genai"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
