import net.clevertree.quizgate.core.AskCatalog;
import net.clevertree.quizgate.core.CurriculumPack;
import net.clevertree.quizgate.core.CurriculumParser;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * CLI: enumerate ask configs for a pack directory → asks.json on stdout or -o path.
 * Usage: java AskCatalogMain &lt;packDir&gt; [-o out.json]
 */
public class AskCatalogMain {
    public static void main(String[] args) throws Exception {
        if (args.length < 1) {
            System.err.println("Usage: AskCatalogMain <packDir> [-o out.json]");
            System.exit(2);
        }
        Path root = Paths.get(args[0]);
        Path out = null;
        for (int i = 1; i < args.length; i++) {
            if ("-o".equals(args[i]) && i + 1 < args.length) {
                out = Paths.get(args[++i]);
            }
        }
        String manifest = Files.readString(root.resolve("manifest.json"));
        String curriculum = Files.readString(root.resolve("curriculum.json"));
        CurriculumPack pack = CurriculumParser.parse(manifest, curriculum);
        String json = AskCatalog.toJson(pack);
        if (out != null) {
            Files.createDirectories(out.getParent() == null ? Paths.get(".") : out.getParent());
            Files.writeString(out, json, StandardCharsets.UTF_8);
            System.err.println("wrote " + out + " asks=" + pack.catalog.size()
                    + " configs=" + AskCatalog.enumerate(pack).size());
        } else {
            System.out.print(json);
        }
    }
}
