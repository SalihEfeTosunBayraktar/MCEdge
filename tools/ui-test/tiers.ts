/**
 * The smoke tier of the UI suite (Q307), in one place: about ten broad tests that need no Gradle, no jdtls and no project outside
 * the repo (they use the committed examples/hello), together a few minutes to about ten with the app starting once per test.
 * `npm run test:smoke` runs these; `npm run test:full` (= test:ui) runs every test.
 *
 * Pick a test for this list when it covers a wide area of the app on its own. Keep it near ten: a smoke run is for after each change.
 */
export const SMOKE = [
  "smoke",            // the app opens a project and lists its elements
  "new-project",      // the new-project flow
  "editor-tabs",      // opening, switching and closing editor tabs
  "save-patches",     // edits are saved as patches and survive a restart
  "keyboard",         // the keyboard paths through the main views
  "gui-editor",       // the GUI editor
  "texture-editor",   // the texture editor
  "block-scale",      // a block editor page with a 3D preview (Q297: collapsed groups, scale)
  "localization-inline", // the language grid
  "agents-view",      // the Agents panel (dates, live agents over MCP)
];
