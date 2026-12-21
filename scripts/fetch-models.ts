import { fetchModel, models, placed } from "../src/server/models.ts";

for (const model of models) {
  if (await placed(model)) continue;
  await fetchModel(model, (bytes) => process.stdout.write(`\r${model.path} ${Math.floor((bytes / model.size) * 100)}%`));
  process.stdout.write("\n");
}
