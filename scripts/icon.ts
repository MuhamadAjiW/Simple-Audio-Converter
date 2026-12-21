import { Resvg } from "@resvg/resvg-js";

// Explorer and the taskbar pick the size nearest their need from these.
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const svg = await Bun.file("assets/icon.svg").text();
const render = (size: number) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();

/** An ICO file whose images are PNGs, which Windows reads since Vista. */
function ico(images: { size: number; png: Uint8Array }[]): Uint8Array {
  const header = 6 + 16 * images.length;
  const out = new Uint8Array(header + images.reduce((sum, { png }) => sum + png.length, 0));
  const view = new DataView(out.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, images.length, true);
  let offset = header;
  images.forEach(({ size, png }, at) => {
    const entry = 6 + 16 * at;
    view.setUint8(entry, size % 256);
    view.setUint8(entry + 1, size % 256);
    view.setUint16(entry + 4, 1, true);
    view.setUint16(entry + 6, 32, true);
    view.setUint32(entry + 8, png.length, true);
    view.setUint32(entry + 12, offset, true);
    out.set(png, offset);
    offset += png.length;
  });
  return out;
}

/** An ICNS file of PNGs, by the type code macOS reads for each size. */
function icns(images: { type: string; png: Uint8Array }[]): Uint8Array {
  const out = new Uint8Array(8 + images.reduce((sum, { png }) => sum + 8 + png.length, 0));
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode("icns"));
  view.setUint32(4, out.length);
  let offset = 8;
  for (const { type, png } of images) {
    out.set(new TextEncoder().encode(type), offset);
    view.setUint32(offset + 4, 8 + png.length);
    out.set(png, offset + 8);
    offset += 8 + png.length;
  }
  return out;
}

const macSizes = { icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512, ic10: 1024, ic11: 32, ic12: 64, ic13: 256, ic14: 512 };

await Bun.write("assets/icon.icns", icns(Object.entries(macSizes).map(([type, size]) => ({ type, png: render(size) }))));
await Bun.write("assets/icon.ico", ico(sizes.map((size) => ({ size, png: render(size) }))));
await Bun.write("assets/icon.png", render(512));
// Android picks the launcher icon for the screen's density.
const densities = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [density, size] of Object.entries(densities)) {
  await Bun.write(`android/app/src/main/res/mipmap-${density}/ic_launcher.png`, render(size));
}
console.log(`Wrote assets/icon.ico with ${sizes.length} sizes, assets/icon.icns, assets/icon.png and the Android launcher icons`);
