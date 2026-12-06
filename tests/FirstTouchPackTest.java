import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

public class FirstTouchPackTest {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args.length > 0 ? args[0] : "UnlockQuiz/assets/curricula/first-touch");
        String manifest = Files.readString(root.resolve("manifest.json"));
        String curriculum = Files.readString(root.resolve("curriculum.json"));
        CurriculumPack pack = CurriculumParser.parse(manifest, curriculum);
        Assert.eq("first-touch", pack.id, "pack id");
        Assert.eq(1, pack.ageMin, "ageMin");
        Assert.eq(3, pack.ageMax, "ageMax");
        Assert.eq(1, pack.difficultyRank, "rank");
        Assert.isTrue(pack.catalog.size() >= 20, "enough items");

        Catalog l0 = pack.catalogFiltered("all", 0);
        Assert.isTrue(l0.size() >= 15, "L0 pool");
        boolean sawMedia = false;
        boolean sawMatch = false;
        for (Question q : l0.all()) {
            Assert.eq("picture", q.type, "picture type id=" + q.id);
            Assert.eq(RenderFormat.CHOICE, RenderFormat.allowedFor(q).get(0), "choice");
            Assert.isTrue(q.hasChoiceMedia(), "choiceMedia id=" + q.id);
            q.validate();
            sawMedia = true;
            if (q.promptMedia != null && !q.promptMedia.isEmpty()) sawMatch = true;
        }
        Assert.isTrue(sawMedia, "media items");
        Assert.isTrue(sawMatch, "match-same with promptMedia");

        System.out.println("FirstTouchPackTest OK items=" + pack.catalog.size()
                + " L0=" + l0.size());
    }
}
