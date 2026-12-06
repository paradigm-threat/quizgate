import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

public class FirstAccessPackTest {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args.length > 0 ? args[0] : "UnlockQuiz/assets/curricula/first-access");
        String manifest = Files.readString(root.resolve("manifest.json"));
        String curriculum = Files.readString(root.resolve("curriculum.json"));
        CurriculumPack pack = CurriculumParser.parse(manifest, curriculum);
        Assert.eq("first-access", pack.id, "pack id");
        Assert.isTrue(pack.catalog.size() >= 40, "enough items");
        Assert.eq(1, pack.roundSize, "round size");

        Catalog l0 = pack.catalogFiltered("all", 0);
        Assert.isTrue(l0.size() >= 10, "L0 pool");
        boolean sawLetter = false;
        boolean sawReverse = false;
        boolean sawAccess = false;
        boolean sawRead = false;
        for (Question q : l0.all()) {
            Assert.isTrue("access".equals(q.type) || "read".equals(q.type),
                    "type access|read id=" + q.id + " type=" + q.type);
            if ("access".equals(q.type)) {
                sawAccess = true;
                if (q.correct.length() == 1 && Character.isLetter(q.correct.charAt(0))) {
                    sawLetter = true;
                }
                // Reverse count-down lives in the stem (e.g. 5, 4, 3, _) — spoken stays
                // "What comes next?" for ask clarity.
                if (looksReverseStem(q.symbolic)) {
                    sawReverse = true;
                }
            } else {
                sawRead = true;
                Assert.eq(1, RenderFormat.allowedFor(q).size(), "read choice-only");
                Assert.eq(RenderFormat.CHOICE, RenderFormat.allowedFor(q).get(0), "read format");
                Assert.isTrue(!q.requires.isEmpty() || q.spoken.contains("{"),
                        "read asks need requires/tokens id=" + q.id);
            }
            Assert.isTrue(RenderFormat.allowedFor(q).size() >= 1, "formats");
            Assert.isTrue(!RenderFormat.allowedFor(q).contains(RenderFormat.TRUE_FALSE),
                    "L0 no true_false id=" + q.id);
        }
        // L1 pool = items with level<=1; every id in L1 must also ban true_false.
        Catalog l1 = pack.catalogFiltered("all", 1);
        for (Question q : l1.all()) {
            Assert.isTrue(!RenderFormat.allowedFor(q).contains(RenderFormat.TRUE_FALSE),
                    "L0/L1 no true_false id=" + q.id);
        }
        Assert.isTrue(sawAccess, "access items");
        Assert.isTrue(sawRead, "L0 has local-profile read items");
        Assert.isTrue(sawLetter, "L0 has letters");
        Assert.isTrue(sawReverse, "L0 has reverse");
        Assert.isTrue(pack.catalog.byId("fa.k.rc.name") != null, "name ask");
        Assert.isTrue(pack.catalog.byId("fa.k.rc.live") != null, "live ask");

        Catalog l3 = pack.catalogFiltered("all", 3);
        Assert.isTrue(l3.size() > l0.size(), "L3 includes lower levels");
        System.out.println("FirstAccessPackTest OK items=" + pack.catalog.size()
                + " L0=" + l0.size() + " L3=" + l3.size());
    }

    /** True when a numeric sequence stem decreases (reverse count-on). */
    private static boolean looksReverseStem(String symbolic) {
        if (symbolic == null || symbolic.isEmpty()) return false;
        String[] parts = symbolic.replace("_", "").replace("□", "").split(",");
        Integer prev = null;
        int steps = 0;
        for (String p : parts) {
            String t = p.trim();
            if (t.isEmpty()) continue;
            try {
                int n = Integer.parseInt(t);
                if (prev != null) {
                    if (n >= prev) return false;
                    steps++;
                }
                prev = n;
            } catch (NumberFormatException e) {
                return false;
            }
        }
        return steps >= 1;
    }
}
