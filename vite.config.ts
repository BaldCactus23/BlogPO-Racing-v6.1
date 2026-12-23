import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"
import gameBuildOutput from "./scripts/build-output"

// Node's built-in runner owns the original Codex .mjs tests in scripts/.
export default defineConfig({
  base: './',
  plugins: [react(), gameBuildOutput()],
  test: { include: ['src/**/*.test.ts'] },
  server: {
    port: 3000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
