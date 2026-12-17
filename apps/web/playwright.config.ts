import { defineConfig, devices } from "@playwright/test";

// Browser tests for the clip path, the app screens, the live captions
// check page, the Listen screen, the Voice card maker, the results and
// study pages (e2e/study.spec.ts), and the Majlis reader and host pages
// (e2e/majlis.spec.ts). They run the real stub speech service
// from services/asr, a production build of this app, and a local stand-in
// for the sample bucket and OpenAI (e2e/stand-in-server.mjs).
//
// To run the deployed check instead, set RAWI_DEPLOYED_URL. See
// e2e/deployed.spec.ts.

const deployedUrl = process.env.RAWI_DEPLOYED_URL?.replace(/\/+$/, "");
const APP_URL = "http://localhost:3000";
const ASR_URL = "http://127.0.0.1:8000";
const STAND_IN_URL = "http://127.0.0.1:8787";

export default defineConfig({
  testDir: "./e2e",
  testMatch: deployedUrl
    ? "deployed.spec.ts"
    : [
        "clip.spec.ts",
        "app.spec.ts",
        "live.spec.ts",
        "listen.spec.ts",
        "card.spec.ts",
        "study.spec.ts",
        "majlis.spec.ts",
      ],
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: deployedUrl ? 300_000 : 60_000,
  use: {
    baseURL: deployedUrl ?? APP_URL,
    trace: "off",
    // The preinstalled browser in the cloud sandbox needs its proxy named.
    proxy: process.env.RAWI_E2E_PROXY ? { server: process.env.RAWI_E2E_PROXY } : undefined,
  },
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: deployedUrl
    ? undefined
    : [
        {
          name: "speech service stub",
          command: "uv run --locked uvicorn --factory rawi_asr.app:create_app --host 127.0.0.1 --port 8000",
          cwd: "../../services/asr",
          env: { RAWI_MODEL_ID: "stub", RAWI_ALLOWED_ORIGINS: APP_URL },
          url: `${ASR_URL}/health`,
          timeout: 120_000,
          reuseExistingServer: !process.env.CI,
        },
        {
          name: "stand-in for samples and OpenAI",
          command: "node e2e/stand-in-server.mjs",
          url: `${STAND_IN_URL}/health`,
          reuseExistingServer: !process.env.CI,
        },
        {
          name: "web app",
          command: "pnpm exec next build && pnpm exec next start --port 3000",
          env: {
            NEXT_PUBLIC_ASR_URL: ASR_URL,
            NEXT_PUBLIC_SAMPLES_BASE_URL: `${STAND_IN_URL}/samples`,
            OPENAI_API_KEY: "e2e-test-key",
            OPENAI_BASE_URL: `${STAND_IN_URL}/v1`,
          },
          url: `${APP_URL}/clip`,
          timeout: 240_000,
          reuseExistingServer: !process.env.CI,
        },
      ],
});
