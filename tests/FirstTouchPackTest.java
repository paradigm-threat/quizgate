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
        String[] quantities = {"one dot", "two dots", "three dots"};
        for (int i = 0; i < quantities.length; i++) {
            String quantity = Integer.toString(i + 1);
            Question count = l0.byId("ft.t.ct." + quantity);
            Assert.isTrue(count.spoken.contains(quantities[i]), "spoken prompt names " + quantity);
            Assert.eq(quantity, count.correct, "named quantity is the answer");
            Assert.eq("ft_count_" + quantity, count.choiceMedia.get(count.choices.indexOf(count.correct)),
                    "correct tile depicts the named quantity");
        }
        Question transfer = pack.catalog.byId("ft.t.ct2.2");
        Assert.eq("media:ft_two_vertical_dots.png", transfer.promptMedia, "existing clients can load the target set from the pack");
        Assert.isTrue(!transfer.choiceMedia.contains(transfer.promptMedia),
                "same cardinality is shown in a different arrangement");


        System.out.println("FirstTouchPackTest OK items=" + pack.catalog.size()
                + " L0=" + l0.size());
    }
}
