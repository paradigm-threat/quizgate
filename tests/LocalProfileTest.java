import net.clevertree.quizgate.core.Catalog;
import net.clevertree.quizgate.core.LocalProfile;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class LocalProfileTest {
    public static void main(String[] args) {
        Question name = new Question(
                "fa.k.rc.name", "read", "My name is", "",
                Arrays.asList("{learner_name}", "Robot", "Zebra", "Mooncat"),
                "{learner_name}", null, 3,
                Collections.singletonList(RenderFormat.CHOICE),
                Collections.singletonList("learner_name"));
        Question live = new Question(
                "fa.k.rc.live", "read", "Where does {learner_name} live?", "",
                Arrays.asList("{home_place}", "Phoenix", "On the Moon", "Atlantis"),
                "{home_place}", null, 3,
                Collections.singletonList(RenderFormat.CHOICE),
                Arrays.asList("learner_name", "home_place"));
        Question access = new Question(
                "fa.k.nf123", "access", "What comes next?", "1, 2, 3, _",
                Arrays.asList("4", "3", "5", "2"), "4", null, 4);

        LocalProfile empty = new LocalProfile("", "");
        Assert.isTrue(empty.materialize(name) == null, "no name → drop name ask");
        Assert.isTrue(empty.materialize(live) == null, "no fields → drop live ask");
        Assert.isTrue(empty.materialize(access) != null, "access always kept");

        LocalProfile nameOnly = new LocalProfile("Alena", "");
        Question mName = nameOnly.materialize(name);
        Assert.isTrue(mName != null, "name set → name ask");
        Assert.eq("My name is", mName.spoken, "spoken unchanged");
        Assert.eq("{learner_name}", mName.correct, "choice token stays unresolved");
        Assert.eq("Alena", mName.displayLabel(0), "label shows name");
        Assert.eq("Robot", mName.displayLabel(1), "distractor label");
        Assert.isTrue(nameOnly.materialize(live) == null, "place missing → drop live");

        LocalProfile full = new LocalProfile("Alena", "Savannah");
        Question mLive = full.materialize(live);
        Assert.isTrue(mLive != null, "both set → live ask");
        Assert.eq("Where does Alena live?", mLive.spoken, "spoken substituted");
        Assert.eq("{home_place}", mLive.correct, "place token stays for stats");
        Assert.eq("Savannah", mLive.displayLabel(0), "place label");
        Assert.eq("Phoenix", mLive.displayLabel(1), "city distractor");
        Assert.eq("On the Moon", mLive.displayLabel(2), "funny place");

        Question localMatch = new LocalProfile("Alena", "  PHOENIX  ").materialize(live);
        Assert.eq(3, localMatch.choices.size(), "remove the distractor matching the local place");
        Assert.eq("PHOENIX", localMatch.displayLabel(0), "keep the local answer label");
        Assert.eq("{home_place}", localMatch.correct, "keep the original answer token");
        Assert.isTrue(!localMatch.choices.contains("Phoenix"), "drop the duplicate literal value");
        Assert.eq("On the Moon", localMatch.displayLabel(1), "remaining labels stay aligned");

        Assert.isTrue(empty.materialize(new Catalog(Arrays.asList(name, live))) == null,
                "all gated questions must leave no playable catalog");
        Question threeChoiceMath = new Question("local.math", "math", "Pick the value.", "1 + 1 = _",
                Arrays.asList("{learner_name}", "2", "3"), "{learner_name}", null, 1,
                Collections.singletonList(RenderFormat.CHOICE), Collections.singletonList("learner_name"));
        Assert.isTrue(new LocalProfile("2", "").materialize(threeChoiceMath) == null,
                "skip a question when personalization leaves fewer than the format minimum");

        Catalog cat = new Catalog(Arrays.asList(name, live, access));
        Catalog gated = empty.materialize(cat);
        Assert.eq(1, gated.size(), "empty profile keeps only access");
        Assert.isTrue(gated.byId("fa.k.nf123") != null, "access id");

        Catalog both = full.materialize(cat);
        Assert.eq(3, both.size(), "full profile keeps all three");

        List<String> keys = LocalProfile.requiredKeys(live);
        Assert.isTrue(keys.contains("learner_name"), "token learner_name");
        Assert.isTrue(keys.contains("home_place"), "token home_place");

        System.out.println("LocalProfileTest OK");
    }
}
