import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler: true,
  env: {
    // Show the demo logins on /auth/signin only when demo accounts are enabled for this deployment.
    NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS: process.env.ENABLE_DEMO_ACCOUNTS === 'true' ? 'true' : 'false',
  },
};

export default nextConfig;
