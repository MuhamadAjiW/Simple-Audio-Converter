// One executable runs the app, and runs again as the voice conversion and cleaning workers.
if (process.argv.includes("--convert")) await import("./jobs/convert/worker.ts");
else if (process.argv.includes("--clean")) await import("./jobs/clean/worker.ts");
else await import("./desktop/app.ts");

export {};
