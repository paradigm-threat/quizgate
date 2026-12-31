import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.CurriculumApproval;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;

import java.nio.file.Files;
import java.nio.file.Path;

public final class CurriculumApprovalTest {
    public static void main(String[] args) throws Exception {
        Path packDir = Path.of(args[0], "first-access");
        CurriculumPack pack = CurriculumParser.parse(Files.readString(packDir.resolve("manifest.json")),
                Files.readString(packDir.resolve("curriculum.json")));
        // Test policy mechanics on a fixture. This does not approve its educational content.
        CurriculumApproval fixture = new CurriculumApproval(pack.id, pack.version, pack.contentSha256,
                "K", 1, true, false);
        Catalog practice = fixture.eligibleQuestions(pack, pack.contentSha256, "all", 9, false);
        require(practice != null && practice.size() == 22, "must pin reviewed tier and level cap");
        Catalog starting = fixture.eligibleQuestions(pack, pack.contentSha256, "all", 0, false);
        require(starting != null && starting.size() < practice.size(), "respect a lower requested level");
        require(fixture.eligibleQuestions(pack, pack.contentSha256, "all", 1, true) == null,
                "practice approval does not authorize scheduled unlock");
        require(fixture.eligibleQuestions(pack, "0".repeat(64), "all", 1, false) == null,
                "different pack bytes are unapproved");
        CurriculumApproval earlier = new CurriculumApproval(pack.id, pack.version - 1, pack.contentSha256,
                "K", 1, true, true);
        require(earlier.eligibleQuestions(pack, pack.contentSha256, "all", 1, true) == null,
                "an older approval does not authorize a newer version");
        System.out.println("Curriculum approval scope tests passed");
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
