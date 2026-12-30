// Panel wiring of the link-page tabs (ProfileTabs.astro + tabs.ts): a tab's place in the key list is its panel number.
export function panelProps<K extends string>(keys: readonly K[], key: K): { id: string; "data-panel": number } {
  const i = keys.indexOf(key);
  return { id: `panel-${i}`, "data-panel": i };
}
