/** Takes screenshots of the card gallery, one per section, on a phone and on a computer. They go to `screenshots/`. */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const SCREENS = { phone: { width: 390, height: 844 }, computer: { width: 1280, height: 800 } };
const FOLDER = 'screenshots';

mkdirSync(FOLDER, { recursive: true });
const server = await createServer({ logLevel: 'error' });
try {
  await server.listen();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const [name, viewport] of Object.entries(SCREENS)) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 2 });
      page.on('pageerror', (error) => { throw error; });
      await page.goto(new URL('gallery.html', server.resolvedUrls!.local[0]).href);
      await page.locator('.field .board').last().waitFor();
      await page.evaluate(() => document.fonts.ready);
      for (const section of await page.locator('#gallery section').all()) {
        const path = `${FOLDER}/${name}-${await section.getAttribute('id')}.png`;
        await section.screenshot({ path });
        console.log(path);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
