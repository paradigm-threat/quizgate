package net.clevertree.quizgate.core;

/**
 * Idle count-block hint sizing: large unit squares that auto-shrink / wrap so
 * {@code a + b = a+b} never clips and always draws the exact unit count.
 * Colors follow common teaching-block value hues (red=1 …) without brand copy.
 */
public final class CountBlocksLayout {
    /**
     * Prefer chunky cubes when few units (e.g. 1+1=2). ~6× the old 14dp dots;
     * height budget in {@link #plan} still keeps quiz chrome on-screen.
     */
    public static final int MAX_BLOCK_DP = 88;
    /** Floor before stacked/wrap layout; still reads as a square, not a speck. */
    public static final int MIN_BLOCK_DP = 30;
    /** Absolute floor if the viewport is extremely narrow. */
    public static final int HARD_MIN_BLOCK_DP = 18;
    /** Default max strip height before shrinking further. */
    public static final int DEFAULT_MAX_HEIGHT_DP = 200;
    /** Gap between adjacent cubes as a fraction of cube size. */
    public static final float GAP_FRACTION = 0.16f;
    /** Horizontal padding around each {@code +}/{@code =} glyph (dp). */
    public static final int OP_PAD_DP = 10;

    /**
     * Value hues inspired by classroom number rods/blocks (1=red … 10=light).
     * Index = count; 0 is neutral grey. Values above 10 reuse 10's fill.
     */
    private static final int[] VALUE_ARGB = {
            0xFF9E9E9E, // 0
            0xFFD32F2F, // 1 red
            0xFFF57C00, // 2 orange
            0xFFFBC02D, // 3 yellow
            0xFF388E3C, // 4 green
            0xFF1976D2, // 5 blue
            0xFF7B1FA2, // 6 purple
            0xFF00897B, // 7 teal
            0xFFC2185B, // 8 magenta
            0xFF546E7A, // 9 blue-grey
            0xFFECEFF1, // 10 light (needs dark stroke in UI)
    };

    public enum Mode {
        /** {@code A + B = S} on one horizontal strip. */
        SINGLE_ROW,
        /** Row1 {@code A + B}; row2 {@code = S} — more room for larger cubes. */
        STACKED
    }

    public static final class Plan {
        public final int left;
        public final int right;
        public final int sum;
        public final int blockPx;
        public final int gapPx;
        public final int opPadPx;
        /** Max cubes per wrap-row inside a group ({@link Integer#MAX_VALUE} = no wrap). */
        public final int maxPerRow;
        public final Mode mode;

        public Plan(int left, int right, int sum, int blockPx, int gapPx, int opPadPx,
                    int maxPerRow, Mode mode) {
            this.left = left;
            this.right = right;
            this.sum = sum;
            this.blockPx = blockPx;
            this.gapPx = gapPx;
            this.opPadPx = opPadPx;
            this.maxPerRow = maxPerRow < 1 ? 1 : maxPerRow;
            this.mode = mode == null ? Mode.SINGLE_ROW : mode;
        }

        public int totalUnits() {
            return totalUnitCount(left, right);
        }

        public int colorLeft() {
            return colorForValue(left);
        }

        public int colorRight() {
            return colorForValue(right);
        }

        public int colorSum() {
            return colorForValue(sum);
        }

        public boolean needsDarkStroke(int value) {
            return value == 10 || value == 0;
        }
    }

    private CountBlocksLayout() {}

    /** Exact cubes drawn for {@code a + b = (a+b)}. */
    public static int totalUnitCount(int a, int b) {
        int left = Math.max(0, a);
        int right = Math.max(0, b);
        return left + right + left + right;
    }

    public static int colorForValue(int n) {
        if (n <= 0) return VALUE_ARGB[0];
        if (n >= VALUE_ARGB.length) return VALUE_ARGB[VALUE_ARGB.length - 1];
        return VALUE_ARGB[n];
    }

    /**
     * Choose the largest cube size that fits {@code availableWidthPx} without
     * clipping. Prefers a single row; falls back to stacked addends/sum, then
     * wrap rows inside each group. Height is capped so the strip cannot shove
     * MC tiles / Skip off-screen.
     */
    public static Plan plan(int a, int b, int availableWidthPx, float density) {
        float d = density > 0.01f ? density : 1f;
        return plan(a, b, availableWidthPx,
                Math.round(DEFAULT_MAX_HEIGHT_DP * d), density);
    }

    public static Plan plan(int a, int b, int availableWidthPx, int maxHeightPx,
                            float density) {
        int left = Math.max(0, a);
        int right = Math.max(0, b);
        int sum = left + right;
        float d = density > 0.01f ? density : 1f;
        int avail = Math.max(1, availableWidthPx);
        int maxH = Math.max(Math.round(HARD_MIN_BLOCK_DP * d), maxHeightPx);
        int opPad = Math.max(4, Math.round(OP_PAD_DP * d));
        int maxPx = Math.max(1, Math.round(MAX_BLOCK_DP * d));
        int minPx = Math.max(1, Math.round(MIN_BLOCK_DP * d));
        int hardMin = Math.max(1, Math.round(HARD_MIN_BLOCK_DP * d));

        // 1) Largest cube on one row.
        for (int block = maxPx; block >= minPx; block--) {
            int gap = gapFor(block);
            if (widthSingleRow(left, right, sum, block, gap, opPad) <= avail
                    && heightOf(Mode.SINGLE_ROW, left, right, sum, block, gap,
                    Integer.MAX_VALUE) <= maxH) {
                return new Plan(left, right, sum, block, gap, opPad, Integer.MAX_VALUE,
                        Mode.SINGLE_ROW);
            }
        }

        // 2) Stacked: A+B on row 1, =S on row 2 — still prefer large cubes.
        for (int block = maxPx; block >= minPx; block--) {
            int gap = gapFor(block);
            if (widthStacked(left, right, sum, block, gap, opPad, Integer.MAX_VALUE) <= avail
                    && heightOf(Mode.STACKED, left, right, sum, block, gap,
                    Integer.MAX_VALUE) <= maxH) {
                return new Plan(left, right, sum, block, gap, opPad, Integer.MAX_VALUE,
                        Mode.STACKED);
            }
        }

        // 3) Stacked + wrap: shrink toward hard min; pick max per-row that fits.
        for (int block = minPx; block >= hardMin; block--) {
            int gap = gapFor(block);
            int cell = block + gap;
            if (cell <= 0) continue;
            int maxCols = Math.max(1, avail / cell);
            for (int perRow = maxCols; perRow >= 1; perRow--) {
                if (widthStacked(left, right, sum, block, gap, opPad, perRow) <= avail
                        && heightOf(Mode.STACKED, left, right, sum, block, gap, perRow)
                        <= maxH) {
                    return new Plan(left, right, sum, block, gap, opPad, perRow,
                            Mode.STACKED);
                }
            }
        }

        // Last resort: hard-min cubes, 1 per wrap-row (vertical rods) — never drop units.
        int block = hardMin;
        int gap = gapFor(block);
        return new Plan(left, right, sum, block, gap, opPad, 1, Mode.STACKED);
    }

    /** Strip height for the chosen mode (includes wrap rows + stacked bands). */
    public static int heightOf(Mode mode, int a, int b, int sum, int blockPx, int gapPx,
                               int maxPerRow) {
        int cell = blockPx + gapPx;
        if (mode == Mode.SINGLE_ROW) {
            int rows = Math.max(rowsFor(a, maxPerRow),
                    Math.max(rowsFor(b, maxPerRow), rowsFor(sum, maxPerRow)));
            rows = Math.max(1, rows);
            return rows * cell;
        }
        int row1 = Math.max(rowsFor(a, maxPerRow), rowsFor(b, maxPerRow));
        int row2 = Math.max(1, rowsFor(sum, maxPerRow));
        // Small band gap between addends row and sum row.
        return (Math.max(1, row1) + row2) * cell + Math.max(4, gapPx);
    }

    public static int gapFor(int blockPx) {
        return Math.max(2, Math.round(blockPx * GAP_FRACTION));
    }

    /**
     * Width of one wrap-row of up to {@code cols} cubes. Matches UI margins
     * ({@code gap/2} on each side of every cube → {@code cols*(block+gap)}).
     */
    public static int groupWidth(int n, int blockPx, int gapPx, int maxPerRow) {
        if (n <= 0) return 0;
        int cols = n;
        if (maxPerRow < Integer.MAX_VALUE) {
            cols = Math.min(n, Math.max(1, maxPerRow));
        }
        return cols * (blockPx + gapPx);
    }

    public static int widthSingleRow(int a, int b, int sum, int blockPx, int gapPx, int opPadPx) {
        int op = operatorWidth(blockPx, opPadPx);
        return groupWidth(a, blockPx, gapPx, Integer.MAX_VALUE)
                + op
                + groupWidth(b, blockPx, gapPx, Integer.MAX_VALUE)
                + op
                + groupWidth(sum, blockPx, gapPx, Integer.MAX_VALUE);
    }

    public static int widthStacked(int a, int b, int sum, int blockPx, int gapPx, int opPadPx,
                                   int maxPerRow) {
        int op = operatorWidth(blockPx, opPadPx);
        int row1 = groupWidth(a, blockPx, gapPx, maxPerRow)
                + op
                + groupWidth(b, blockPx, gapPx, maxPerRow);
        int row2 = op + groupWidth(sum, blockPx, gapPx, maxPerRow);
        return Math.max(row1, row2);
    }

    /** Approximate glyph strip width ({@code +} / {@code =}). */
    public static int operatorWidth(int blockPx, int opPadPx) {
        int glyph = Math.max(blockPx * 2 / 3, Math.round(blockPx * 0.55f));
        return glyph + 2 * Math.max(0, opPadPx);
    }

    /** Rows needed to place {@code n} cubes at {@code maxPerRow}. */
    public static int rowsFor(int n, int maxPerRow) {
        if (n <= 0) return 0;
        int pr = maxPerRow < 1 ? 1 : maxPerRow;
        if (pr == Integer.MAX_VALUE) return 1;
        return (n + pr - 1) / pr;
    }
}
