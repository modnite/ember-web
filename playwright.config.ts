import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against a scratch Hearth server with the built app in front of it (tests/serve.mjs), in the engines people use:
// WebKit in iPhone, iPad and desktop shapes. HEARTH_CHROMIUM=<path to Chromium> runs them in that Chromium instead, as a phone and a computer.
const chromium = process.env.HEARTH_CHROMIUM;
const base = process.env.HEARTH_URL ?? 'http://localhost:18300';
export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  retries: 0,
  use: { baseURL: base, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: chromium ? [
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions: { executablePath: chromium } } },
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 }, launchOptions: { executablePath: chromium } } },
  ] : [
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] } },
    { name: 'ipad-webkit', use: { ...devices['iPad (gen 7)'] } },
    { name: 'desktop-webkit', use: { browserName: 'webkit', viewport: { width: 1280, height: 800 } } },
  ],
});
