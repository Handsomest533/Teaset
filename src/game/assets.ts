// Vite replaces this table in a player build. Dev and the editor read public/assets.
declare const __GAME_ART__: Record<string, string>
const images = typeof __GAME_ART__ === 'undefined' ? undefined : __GAME_ART__

export function asset(path: string) {
  return images ? images[path] : './assets/' + path
}
