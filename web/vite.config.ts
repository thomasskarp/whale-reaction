import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: {
    global: "globalThis",
  },
  resolve: {
    dedupe: [
      "@solana/web3.js",
      "@anchor-lang/core",
      "@solana/spl-token",
      "bn.js",
      "buffer",
    ],
  },
  optimizeDeps: {
    include: [
      "buffer",
      "bs58",
      "@solana/web3.js",
      "@anchor-lang/core",
      "@solana/spl-token",
      "@pm-amm/sdk",
      "@pm-amm/sdk/math",
    ],
    esbuildOptions: {
      define: {
        global: "globalThis",
      },
    },
  },
  build: {
    target: "es2022",
    commonjsOptions: {
      transformMixedEsModules: true,
    },
  },
});
