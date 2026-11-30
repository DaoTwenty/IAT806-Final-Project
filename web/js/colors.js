// Stable colour per class name. Same class -> same colour everywhere in the session.
const PALETTE = ['#ff5a5a', '#4fc8ff', '#ffd23c', '#78f078', '#e678ff', '#ff9a3c', '#3cffdc',
                 '#ff7ac8', '#a0a8ff', '#c8ff5a', '#ffb4a0', '#5affa0', '#f0f0f0', '#b48cff'];

export function makeColorMap() {
  const seen = new Map();
  return cls => {
    if (!seen.has(cls)) seen.set(cls, PALETTE[seen.size % PALETTE.length]);
    return seen.get(cls);
  };
}
