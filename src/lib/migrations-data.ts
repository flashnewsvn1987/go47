// Vite nhúng nội dung các tệp migrations/*.sql vào Worker lúc build.
const mods = import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const MIGRATION_FILES: Record<string, string> = Object.fromEntries(Object.entries(mods).map(([p, sql]) => [p.split('/').pop()!, sql]));
