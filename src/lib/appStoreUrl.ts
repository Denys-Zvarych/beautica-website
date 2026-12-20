/** Pure App Store URL builder (no imports: importable by plain `node --test`). Empty id -> null; digits only, else throws. */
export function buildAppStoreUrl(id: string): string | null {
  if (id === "") return null;
  if (!/^\d+$/.test(id)) throw new Error(`ios-app.json appStoreId must be digits only, got ${JSON.stringify(id)}`);
  return `https://apps.apple.com/app/id${id}`;
}
