import { expect, test } from "@playwright/test";
import { SAMPLE_CLIPS, sampleUrl } from "../lib/clip/samples";
import { decodeWav, inflateWav } from "./wav";

// One check against the deployed address and the live speech service: a
// file close to the 25 MB limit goes from the browser to the service and
// captions come back. It runs only when RAWI_DEPLOYED_URL is set:
//
//   RAWI_DEPLOYED_URL=<the address of the deployed app> \
//   RAWI_SAMPLES_BASE_URL=<the samples folder address> \
//   RAWI_EXPECTED_MODEL_ID=<the model the service should report> \
//   pnpm e2e
//
// The file is built from the first sample clip, repeated, so it holds real
// speech and nothing is read from git.

const samplesBaseUrl = process.env.RAWI_SAMPLES_BASE_URL;
const expectedModel = process.env.RAWI_EXPECTED_MODEL_ID;
const TARGET_BYTES = 24.5 * 1024 * 1024;
const MAX_SECONDS = 150;

test("a file close to the size limit is captioned by the live service", async ({ page }) => {
  test.skip(!samplesBaseUrl, "RAWI_SAMPLES_BASE_URL is not set");

  const sample = await page.request.get(sampleUrl(samplesBaseUrl as string, SAMPLE_CLIPS[0]));
  expect(sample.ok()).toBe(true);
  const big = inflateWav(decodeWav(await sample.body()), TARGET_BYTES, MAX_SECONDS);
  expect(big.length).toBeGreaterThan(24 * 1024 * 1024);
  expect(big.length).toBeLessThanOrEqual(25 * 1024 * 1024);

  await page.goto("/clip");
  await page.getByLabel(/upload your own audio file/i).setInputFiles({
    name: "near-limit.wav",
    mimeType: "audio/wav",
    buffer: big,
  });

  await expect(page.getByTestId("caption-line").first()).toBeVisible({ timeout: 240_000 });
  await expect(page.getByTestId("caption-line").locator('p[lang="ar"]').first()).not.toBeEmpty();
  const modelId = await page.getByTestId("model-id").textContent();
  console.log(`model_id shown on the page: ${modelId}`);
  console.log(`captions: ${await page.getByTestId("caption-line").count()}`);
  if (expectedModel) expect(modelId).toBe(expectedModel);
  else expect(modelId).not.toBe("stub");
});
