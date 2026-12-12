type UnauthorizedListener = (notice?: string) => void;

let unauthorizedListener: UnauthorizedListener | null = null;

export function registerUnauthorizedHandler(listener: UnauthorizedListener): void {
  unauthorizedListener = listener;
}

export function triggerUnauthorized(notice?: string): void {
  unauthorizedListener?.(notice);
}
