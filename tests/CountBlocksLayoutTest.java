import net.clevertree.quizgate.core.CountBlocksLayout;

public class CountBlocksLayoutTest {
    public static void main(String[] args) {
        testTotalUnits();
        testColorsByValue();
        testSmallSumGetsChunkyBlocks();
        testLargeSumFitsWithoutOverflow();
        testExactUnitsNeverDropped();
        testStackedWhenSingleRowTooTight();
        testWrapRowsMath();
        testZeroAddend();
        testHeightBudgetShrinks();
        System.out.println("CountBlocksLayoutTest OK");
    }

    private static void testTotalUnits() {
        Assert.eq(4, CountBlocksLayout.totalUnitCount(1, 1), "1+1=2 → 4 cubes");
        Assert.eq(16, CountBlocksLayout.totalUnitCount(4, 4), "4+4=8 → 16 cubes");
        Assert.eq(0, CountBlocksLayout.totalUnitCount(0, 0), "0+0");
        Assert.eq(6, CountBlocksLayout.totalUnitCount(0, 3), "0+3=3 → 6");
    }

    private static void testColorsByValue() {
        Assert.isTrue(CountBlocksLayout.colorForValue(1) != CountBlocksLayout.colorForValue(2),
                "1 vs 2 differ");
        Assert.isTrue(CountBlocksLayout.colorForValue(3) != CountBlocksLayout.colorForValue(5),
                "3 vs 5 differ");
        // Teaching-block palette: 1 red-ish, 4 green-ish, 5 blue-ish (ARGB).
        int c1 = CountBlocksLayout.colorForValue(1);
        int c4 = CountBlocksLayout.colorForValue(4);
        int c5 = CountBlocksLayout.colorForValue(5);
        Assert.isTrue(((c1 >> 16) & 0xFF) > ((c1 >> 8) & 0xFF), "1 is red-dominant");
        Assert.isTrue(((c4 >> 8) & 0xFF) > ((c4 >> 16) & 0xFF), "4 is green-dominant");
        Assert.isTrue((c5 & 0xFF) > ((c5 >> 16) & 0xFF), "5 is blue-dominant");
        Assert.eq(CountBlocksLayout.colorForValue(10), CountBlocksLayout.colorForValue(99),
                "≥10 share light fill");
    }

    private static void testSmallSumGetsChunkyBlocks() {
        float dens = 2f;
        // Tablet-ish column (~88% of 1200px ≈ 1056).
        CountBlocksLayout.Plan p = CountBlocksLayout.plan(1, 1, 1056, dens);
        Assert.eq(4, p.totalUnits(), "units");
        Assert.eq(CountBlocksLayout.Mode.SINGLE_ROW, p.mode, "1+1 stays one row");
        int maxPx = Math.round(CountBlocksLayout.MAX_BLOCK_DP * dens);
        Assert.isTrue(p.blockPx >= Math.round(0.85f * maxPx),
                "1+1 nearly max cube size got=" + p.blockPx + " max=" + maxPx);
        Assert.isTrue(p.blockPx >= Math.round(64 * dens),
                "1+1 at least ~64dp got=" + p.blockPx);
        assertFits(p, 1056);
    }

    private static void testHeightBudgetShrinks() {
        float dens = 2f;
        // Tiny height budget must shrink cubes but keep all 16 units.
        CountBlocksLayout.Plan p = CountBlocksLayout.plan(4, 4, 900, 80, dens);
        Assert.eq(16, p.totalUnits(), "height budget keeps units");
        Assert.isTrue(
                CountBlocksLayout.heightOf(p.mode, p.left, p.right, p.sum,
                        p.blockPx, p.gapPx, p.maxPerRow) <= 80
                        || p.blockPx <= Math.round(CountBlocksLayout.HARD_MIN_BLOCK_DP * dens),
                "respects height or hard-min");
        assertFits(p, 900);
    }

    private static void testLargeSumFitsWithoutOverflow() {
        float dens = 2f;
        int avail = 720; // narrower phone column
        CountBlocksLayout.Plan p = CountBlocksLayout.plan(4, 4, avail, dens);
        Assert.eq(16, p.totalUnits(), "16 cubes");
        assertFits(p, avail);
        Assert.isTrue(p.blockPx >= Math.round(CountBlocksLayout.HARD_MIN_BLOCK_DP * dens),
                "not below hard min");
        Assert.isTrue(p.blockPx <= Math.round(CountBlocksLayout.MAX_BLOCK_DP * dens),
                "not above max");
    }

    private static void testExactUnitsNeverDropped() {
        float dens = 1.5f;
        int[][] cases = {
                {1, 1}, {1, 2}, {2, 2}, {3, 2}, {4, 4}, {5, 3}, {0, 5}, {6, 4}, {8, 2}
        };
        for (int[] c : cases) {
            for (int avail : new int[] {320, 480, 720, 1080}) {
                CountBlocksLayout.Plan p = CountBlocksLayout.plan(c[0], c[1], avail, dens);
                Assert.eq(CountBlocksLayout.totalUnitCount(c[0], c[1]), p.totalUnits(),
                        "units a=" + c[0] + " b=" + c[1] + " w=" + avail);
                Assert.eq(c[0] + c[1], p.sum, "sum");
                assertFits(p, avail);
                int placed = placedUnits(p.left, p.maxPerRow)
                        + placedUnits(p.right, p.maxPerRow)
                        + placedUnits(p.sum, p.maxPerRow);
                Assert.eq(p.totalUnits(), placed, "placed equals total");
            }
        }
    }

    private static void testStackedWhenSingleRowTooTight() {
        float dens = 3f;
        // Tiny width forces stacked / wrap rather than impossible single row of 16.
        CountBlocksLayout.Plan p = CountBlocksLayout.plan(4, 4, 400, dens);
        Assert.eq(16, p.totalUnits(), "units");
        assertFits(p, 400);
        Assert.isTrue(p.mode == CountBlocksLayout.Mode.STACKED
                        || p.blockPx <= Math.round(CountBlocksLayout.MIN_BLOCK_DP * dens),
                "tight width uses stack or shrink mode=" + p.mode + " block=" + p.blockPx);
    }

    private static void testWrapRowsMath() {
        Assert.eq(0, CountBlocksLayout.rowsFor(0, 3), "empty");
        Assert.eq(1, CountBlocksLayout.rowsFor(3, 3), "exact");
        Assert.eq(2, CountBlocksLayout.rowsFor(4, 3), "wrap");
        Assert.eq(1, CountBlocksLayout.rowsFor(5, Integer.MAX_VALUE), "no wrap");
    }

    private static void testZeroAddend() {
        CountBlocksLayout.Plan p = CountBlocksLayout.plan(0, 2, 800, 2f);
        Assert.eq(0, p.left, "left 0");
        Assert.eq(2, p.right, "right");
        Assert.eq(2, p.sum, "sum");
        Assert.eq(4, p.totalUnits(), "0+2=2 → 4 cubes");
        assertFits(p, 800);
    }

    private static int placedUnits(int n, int maxPerRow) {
        if (n <= 0) return 0;
        // Wrapping never drops units — rows × capacity covers n.
        int rows = CountBlocksLayout.rowsFor(n, maxPerRow);
        int cap = maxPerRow == Integer.MAX_VALUE ? n : maxPerRow;
        Assert.isTrue(rows * cap >= n, "capacity covers n=" + n);
        return n;
    }

    private static void assertFits(CountBlocksLayout.Plan p, int avail) {
        int w;
        if (p.mode == CountBlocksLayout.Mode.SINGLE_ROW) {
            w = CountBlocksLayout.widthSingleRow(p.left, p.right, p.sum,
                    p.blockPx, p.gapPx, p.opPadPx);
        } else {
            w = CountBlocksLayout.widthStacked(p.left, p.right, p.sum,
                    p.blockPx, p.gapPx, p.opPadPx, p.maxPerRow);
        }
        Assert.isTrue(w <= avail,
                "fits mode=" + p.mode + " w=" + w + " avail=" + avail
                        + " block=" + p.blockPx + " perRow=" + p.maxPerRow);
    }
}
