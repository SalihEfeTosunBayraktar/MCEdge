/**
 * Helper for tests that walk the pages of an editor and measure or audit their fields (Q307). Groups such as "Extra settings"
 * start collapsed (Q297) and render no fields until opened, so a walker that does not open them silently measures less.
 */
import type { App } from "./cdp.ts";

/** Opens every collapsed group under `root` (nested ones too); returns how many it opened. */
export async function openCollapsedGroups(app: App, root = "document"): Promise<number> {
  let opened = 0;
  for (let round = 0; round < 6; round++) {
    const n = await app.eval<number>(`(() => { const buttons = [...${root}.querySelectorAll('.fgtoggle[aria-expanded="false"]')]; buttons.forEach((b) => b.click()); return buttons.length; })()`);
    if (n === 0) break;
    opened += n;
    await app.sleep(80);
  }
  return opened;
}
