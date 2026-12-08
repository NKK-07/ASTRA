// Where the data lives. "local" (the default): this browser's IndexedDB, as before. "server": the Postgres database
// behind /api/v1. Chosen at build time with NEXT_PUBLIC_BACKEND=server, so one build is one mode.
//
// Story mode (lib/client/story.ts) overrides both for one tab: the tab runs on a private copy in this browser
// (IndexedDB "astratest-story"), even on a server build, and never writes to the live platform. It is switched on by a
// sessionStorage flag that the /story page sets before reloading, so it is read once, when the app's modules load.
export const STORY_KEY = "astratest.story";
export const STORY_DB_NAME = "astratest-story";

function storyFlag(): boolean {
  try { return typeof window !== "undefined" && window.sessionStorage.getItem(STORY_KEY) === "1"; } catch { return false; }
}

export const STORY_MODE: boolean = storyFlag();
export const SERVER_MODE: boolean = process.env.NEXT_PUBLIC_BACKEND === "server" && !STORY_MODE;
