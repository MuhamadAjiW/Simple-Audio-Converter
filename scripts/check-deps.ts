import pkg from "../package.json";

// Refuses a dependency without an exact version, so every install resolves the same code.
const sections = { dependencies: pkg.dependencies, devDependencies: pkg.devDependencies } as Record<string, Record<string, string>>;
const loose = Object.entries(sections).flatMap(([section, deps]) =>
  Object.entries(deps ?? {})
    .filter(([, version]) => !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version))
    .map(([name, version]) => `${section}.${name} is "${version}". Pin it to an exact version, such as "1.2.3".`),
);
if (!/^bun@\d+\.\d+\.\d+$/.test(pkg.packageManager ?? "")) loose.push(`packageManager is "${pkg.packageManager}". Pin it as "bun@x.y.z".`);
if (loose.length) {
  for (const line of loose) console.error(line);
  process.exit(1);
}
