export const PROMPT_A = `Create a crisp 16-bit retro RPG pixel art battle sprite of [CHARACTER DESCRIPTION], in the exact classic Final Fantasy Brave Exvius standing battle style.
Requirements:
- Single full-body character centered on a 128x128 transparent PNG canvas (no background, no scenery, no text).
- Character facing LEFT toward the left edge of the image.
- Standing idle battle pose, roughly 58 pixels tall, feet flat on the bottom baseline with 2px bottom padding.
- Solid crisp pixel edges with NO glowing aura, NO colored halo, NO drop shadow, and NO ground circle under the feet.`;

export const PROMPT_B = `Convert the person (or pet) in the attached photo into a crisp 16-bit retro RPG pixel art battle sprite matching classic Final Fantasy Brave Exvius proportions. Keep their hair, outfit colors, glasses, and key accessories faithfully recognizable in pixel form.
Requirements:
- Single full-body pixel sprite on a 128x128 transparent PNG canvas (zero background, zero frame, zero text).
- Facing LEFT toward the left edge of the image.
- Compact heroic chibi-RPG proportions (~58px tall), crisp binary pixel edges.
- ZERO colored glow, ZERO magic halo, ZERO ground circle, and ZERO soft drop shadow beneath the feet.`;

export const PROMPT_C = `Create a 6-frame RPG battle sprite sheet of [CHARACTER DESCRIPTION] arranged in ONE single horizontal row (1 row by 6 columns, total size 768x128 pixels ... strictly NEVER a 3x2 grid).
Place 6 evenly spaced 128x128 cells side-by-side from left to right:
1. Idle standing  2. Ready/cast stance  3. Attack swing  4. Hurt/flinch  5. Victory pose  6. Kneel/KO
Requirements:
- Transparent PNG background with crisp pixel edges.
- Every frame faces LEFT, uses the exact same character scale (~58px tall) and foot baseline (2px bottom padding).
- ZERO colored glow, ZERO halo, ZERO ground circle, ZERO divider lines, and ZERO text labels.`;

export const QUICK_FIXES = [
  { title: "Facing right instead of left?", text: "Flip the character horizontally so they face the LEFT edge, keeping all gear and text clean." },
  { title: "Stacked frames in 3x2?", text: "Do NOT stack rows. Place all 6 frames side-by-side in ONE single wide horizontal row (768x128, 1x6)." },
  { title: "Added a glowing aura or ground circle?", text: "Remove every glow, colored halo, shadow, and circle under the feet. Keep only solid pixel art on a plain transparent background." },
];
