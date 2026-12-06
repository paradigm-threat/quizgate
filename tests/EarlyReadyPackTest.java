import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.LocalProfile;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

public class EarlyReadyPackTest {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args.length > 0 ? args[0] : "UnlockQuiz/assets/curricula/early-ready");
        String manifest = Files.readString(root.resolve("manifest.json"));
        String curriculum = Files.readString(root.resolve("curriculum.json"));
        CurriculumPack pack = CurriculumParser.parse(manifest, curriculum);
        Assert.eq("early-ready", pack.id, "pack id");
        Assert.eq(3, pack.ageMin, "ageMin");
        Assert.eq(5, pack.ageMax, "ageMax");
        Assert.eq(3, pack.difficultyRank, "rank");
        Assert.isTrue(pack.catalog.size() >= 30, "enough items");

        Catalog l0 = pack.catalogFiltered("all", 0);
        Assert.isTrue(l0.size() >= 10, "L0 pool");
        boolean sawWorld = false;
        boolean sawRead = false;
        for (Question q : l0.all()) {
            Assert.isTrue("world".equals(q.type) || "read".equals(q.type),
                    "type world|read id=" + q.id);
            Assert.eq(RenderFormat.CHOICE, RenderFormat.allowedFor(q).get(0), "choice");
            if ("world".equals(q.type)) sawWorld = true;
            if ("read".equals(q.type)) sawRead = true;
            q.validate();
        }
        Assert.isTrue(sawWorld, "world items");
        Assert.isTrue(sawRead, "gated read items in catalog");

        LocalProfile empty = new LocalProfile("", "");
        Catalog gated = empty.materialize(l0);
        Assert.isTrue(gated.byId("er.t.rc.name") == null, "name ask gated");
        Assert.isTrue(gated.byId("er.t.c1a") != null, "count kept");

        LocalProfile full = new LocalProfile("Alena", "Savannah");
        Catalog open = full.materialize(l0);
        Assert.isTrue(open.byId("er.t.rc.name") != null, "name ask open");

        System.out.println("EarlyReadyPackTest OK items=" + pack.catalog.size()
                + " L0=" + l0.size());
    }
}
