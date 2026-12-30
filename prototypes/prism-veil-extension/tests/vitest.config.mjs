import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

// Run from the repo root:  npx vitest run --config prototypes/prism-veil-extension/tests/vitest.config.mjs
export default defineConfig({
  test: {
    root: here,
    environment: "happy-dom",
    // no test reaches the network: a fixture's frame, script or stylesheet address is never loaded (2026-11-19: the frames in the
    // slot fixtures were being fetched from the sites they name)
    environmentOptions: { happyDOM: { settings: { disableIframePageLoading: true, disableJavaScriptFileLoading: true, disableCSSFileLoading: true } } },
    setupFiles: ["./setup.mjs"],
    include: ["**/*.test.mjs"],
  },
});
