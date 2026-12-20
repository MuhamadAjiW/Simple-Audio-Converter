// One executable runs the app, and runs again as the voice conversion worker.
if (process.argv.includes("--convert")) await import("./convert/worker.ts");
else await import("./app.ts");
export {};
