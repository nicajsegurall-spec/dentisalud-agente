import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

/** Load .md as raw string in Node tests (mirrors Wrangler Text rule). */
function mdAsText(): Plugin {
  return {
    name: "md-as-text",
    transform(_code, id) {
      if (id.endsWith(".md")) {
        const text = readFileSync(id, "utf8");
        return { code: `export default ${JSON.stringify(text)}`, map: null };
      }
    },
  };
}

export default defineConfig({
  plugins: [mdAsText()],
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
});
