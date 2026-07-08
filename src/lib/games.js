// Per-game color code, reused across floor cards and slot rows.
export const GAME_COLORS = {
  PS:       '#4f7bff',
  TT:       '#ff6b6b',
  POOL:     '#22c55e',
  FOOSBALL: '#f5a623',
  CARROM:   '#c8873f',
  CHESS:    '#a855f7',
}

// Stable display order within a floor.
export const GAME_ORDER = ['TT', 'POOL', 'FOOSBALL', 'PS', 'CARROM', 'CHESS']

export function gameColor(code) {
  return GAME_COLORS[code] ?? '#8a8fb8'
}
