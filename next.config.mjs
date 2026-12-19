// STATIC_DEMO=1 builds a static copy for GitHub Pages (see scripts/build-demo.mjs).
const demo = process.env.STATIC_DEMO === "1";
const basePath = demo ? process.env.BASE_PATH ?? "/clearway" : "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  ...(demo && { output: "export", basePath, trailingSlash: true, images: { unoptimized: true } }),
  env: {
    NEXT_PUBLIC_STATIC_DEMO: demo ? "1" : "",
    NEXT_PUBLIC_BASE_PATH: basePath,
  },
};

export default nextConfig;
