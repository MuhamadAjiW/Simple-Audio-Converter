/** Opens an address in the system's browser, and returns false when the system has nothing to open it with. */
export function openExternal(url: string): boolean {
  const argv =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : process.platform === "darwin"
        ? ["open", url]
        : ["xdg-open", url];
  try {
    Bun.spawn(argv, { stdio: ["ignore", "ignore", "ignore"], windowsHide: true });
    return true;
  } catch {
    return false;
  }
}
