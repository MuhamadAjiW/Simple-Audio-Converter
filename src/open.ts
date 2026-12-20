/** Opens an address in the system's browser. */
export function openExternal(url: string) {
  const argv =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : process.platform === "darwin"
        ? ["open", url]
        : ["xdg-open", url];
  Bun.spawn(argv, { stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
}
