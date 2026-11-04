// Where the data lives. "local" (the default): this browser's IndexedDB, as before. "server": the Postgres database
// behind /api/v1. Chosen at build time with NEXT_PUBLIC_BACKEND=server, so one build is one mode.
export const SERVER_MODE: boolean = process.env.NEXT_PUBLIC_BACKEND === "server";
