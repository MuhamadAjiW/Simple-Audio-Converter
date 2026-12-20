// The package ships TypeScript source that does not type-check, so the check reads this instead.
declare module "webview-bun" {
  export enum SizeHint {
    NONE = 0,
    MIN = 1,
    MAX = 2,
    FIXED = 3,
  }
  export class Webview {
    constructor(debug?: boolean, size?: { width: number; height: number; hint: SizeHint });
    readonly unsafeHandle: unknown;
    title: string;
    size: { width: number; height: number; hint: SizeHint };
    navigate(url: string): void;
    run(): void;
  }
}
