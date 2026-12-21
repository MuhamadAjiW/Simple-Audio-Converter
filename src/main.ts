// One executable runs the app, and runs again as the voice conversion and cleaning workers.
if (process.argv.includes("--convert")) await import("./convert/worker.ts");
else if (process.argv.includes("--clean")) await import("./clean/worker.ts");
else await import("./app.ts");

export {};
