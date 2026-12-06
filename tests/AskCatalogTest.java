import net.clevertree.quizgate.core.AskCatalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;
import net.clevertree.quizgate.core.MathPresentation;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class AskCatalogTest {
    public static void main(String[] args) throws Exception {
        Path root = Paths.get(args.length > 0 ? args[0] : "UnlockQuiz/assets/curricula/first-access");
        String manifest = Files.readString(root.resolve("manifest.json"));
        String curriculum = Files.readString(root.resolve("curriculum.json"));
        CurriculumPack pack = CurriculumParser.parse(manifest, curriculum);
        List<AskCatalog.AskConfig> asks = AskCatalog.enumerate(pack);
        Assert.isTrue(asks.size() >= pack.catalog.size(), "at least one config per item");
        Set<String> ids = new HashSet<>();
        boolean sawChoiceBlank = false;
        boolean sawOpaqueFill = false;
        for (AskCatalog.AskConfig a : asks) {
            Assert.isTrue(ids.add(a.configId), "unique config_id " + a.configId);
            Assert.isTrue(a.questionId != null && !a.questionId.isEmpty(), "qid");
            if ("choice".equals(a.format) || "equation".equals(a.format)) {
                if (a.displaySymbolic.contains(MathPresentation.ACCESS_BLANK)
                        || a.displaySymbolic.contains("_")) {
                    sawChoiceBlank = true;
                }
            }
            if ("true_false".equals(a.format) && a.displaySymbolic.matches(".*, \\d+$")
                    && !a.displaySymbolic.contains("→") && !a.displaySymbolic.contains("=")) {
                sawOpaqueFill = true;
            }
        }
        if ("first-access".equals(pack.id) || "access".equals(pack.catalog.all().get(0).type)) {
            Assert.isTrue(sawChoiceBlank, "sequence blank visible");
            Assert.isTrue(!sawOpaqueFill, "no opaque filled sequence TF");
        } else {
            Assert.isTrue(!sawOpaqueFill, "no opaque filled sequence TF");
        }
        Assert.isTrue(MathPresentation.allFalseNumericTokens(9).size() >= 2, "false tokens");
        System.out.println("AskCatalogTest OK configs=" + asks.size() + " pack=" + pack.id);
    }
}
