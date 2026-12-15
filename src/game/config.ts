/** Portrait-friendly board: more rows than columns, square tiles */
export const COLS = 8
export const ROWS = 12
/** @deprecated prefer COLS — kept as column count alias for older call sites */
export const SIZE = COLS
export const CELL_COUNT = COLS * ROWS
/** Clear target — raised so peak spawns / cascades cannot rush a quick clear. */
export const WIN_VALUE = 8192
