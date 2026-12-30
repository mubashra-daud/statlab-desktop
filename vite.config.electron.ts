import { defineConfig } from "vite";
import path from "node:path";
import { builtinModules } from "node:module";

const external = [
  "electron",
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
];

export default defineConfig(({ mode }) => {
  const isProd = mode === "production";
  return {
    resolve: {
      alias: {
        "@shared": path.resolve(__dirname, "src/shared"),
      },
    },
    build: {
      outDir: "dist-electron",
      emptyOutDir: false,
      sourcemap: !isProd,
      minify: isProd,
      ssr: true,
      target: "node20",
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, "electron/main.ts"),
          preload: path.resolve(__dirname, "electron/preload.ts"),
        },
        external,
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
          chunkFileNames: "chunks/[name]-[hash].cjs",
        },
      },
    },
  };
});
