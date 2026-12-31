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
                // Reverse count/letter stems are L2+ only (too hard for L0/L1).
                Assert.isTrue(!looksReverseStem(q.symbolic),
                        "L0 must not include reverse stem id=" + q.id + " " + q.symbolic);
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
        // L1 pool = items with level<=1; forward only; ban true_false.
        Catalog l1 = pack.catalogFiltered("all", 1);
        for (Question q : l1.all()) {
            Assert.isTrue(!RenderFormat.allowedFor(q).contains(RenderFormat.TRUE_FALSE),
                    "L0/L1 no true_false id=" + q.id);
            if ("access".equals(q.type)) {
                Assert.isTrue(!looksReverseStem(q.symbolic),
                        "L1 must not include reverse stem id=" + q.id + " " + q.symbolic);
                if (l0.byId(q.id) == null) {
                    for (Question intro : l0.all()) {
                        Assert.isTrue(!q.symbolic.equals(intro.symbolic),
                                "L1 adds a new sequence rather than an L0 repeat id=" + q.id);
                    }
                }
            }
        }
        Assert.isTrue(sawAccess, "access items");
        Assert.isTrue(sawRead, "L0 has local-profile read items");
        Assert.isTrue(sawLetter, "L0 has letters");
        boolean sawTypeNumber = false;
        boolean sawTypeLetter = false;
        for (Question q : l0.all()) {
            if ("Type this number.".equals(q.spoken)) sawTypeNumber = true;
            if ("Type this letter.".equals(q.spoken)) sawTypeLetter = true;
        }
        for (Question q : pack.catalog.all()) {
            if ("Type this number.".equals(q.spoken) || "Type this letter.".equals(q.spoken)) {
                Assert.eq(java.util.List.of(RenderFormat.EQUATION), RenderFormat.allowedFor(q),
                        "typed recall must use the pad id=" + q.id);
            }
        }
        Assert.isTrue(sawTypeNumber, "L0 has type-this-number echo");
        Assert.isTrue(sawTypeLetter, "L0 has type-this-letter echo");
        Assert.isTrue(pack.catalog.byId("fa.k.rc.name") != null, "name ask");
        Assert.isTrue(pack.catalog.byId("fa.k.rc.live") != null, "live ask");

        Catalog l2 = pack.catalogFiltered("all", 2);
        boolean sawReverse = false;
        boolean sawDcb = false;
        for (Question q : l2.all()) {
            if (looksReverseStem(q.symbolic)) sawReverse = true;
            if (q.symbolic != null && q.symbolic.replace(" ", "").startsWith("D,C,B")) {
                sawDcb = true;
            }
        }
        Assert.isTrue(sawReverse, "L2+ has reverse");
        Assert.isTrue(sawDcb, "L2+ has D,C,B letter reverse");
        Assert.isTrue(l2.size() > l1.size(), "L2 adds reverse beyond L1");

        Catalog l3 = pack.catalogFiltered("all", 3);
        Assert.isTrue(l3.size() > l0.size(), "L3 includes lower levels");
        System.out.println("FirstAccessPackTest OK items=" + pack.catalog.size()
                + " L0=" + l0.size() + " L1=" + l1.size()
                + " L2=" + l2.size() + " L3=" + l3.size());
    }

    /** True when a numeric or letter sequence stem decreases (reverse count-on / alphabet). */
    private static boolean looksReverseStem(String symbolic) {
        if (symbolic == null || symbolic.isEmpty()) return false;
        String[] parts = symbolic.replace("_", "").replace("□", "").split(",");
        Integer prev = null;
        int steps = 0;
        boolean anyLetter = false;
        for (String p : parts) {
            String t = p.trim();
            if (t.isEmpty()) continue;
            int n;
            try {
                n = Integer.parseInt(t);
            } catch (NumberFormatException e) {
                if (t.length() == 1 && Character.isLetter(t.charAt(0))) {
                    n = Character.toUpperCase(t.charAt(0));
                    anyLetter = true;
                } else {
                    return false;
                }
            }
            if (prev != null) {
                if (n >= prev) return false;
                steps++;
            }
            prev = n;
        }
        return steps >= 1 && (anyLetter || true);
    }
}
