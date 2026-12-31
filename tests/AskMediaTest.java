import net.clevertree.quizgate.core.AskMedia;
import net.clevertree.quizgate.core.Question;
import net.clevertree.quizgate.core.RenderFormat;

import java.util.Arrays;
import java.util.Collections;

public class AskMediaTest {
    public static void main(String[] args) {
        Assert.eq("ft_red", AskMedia.drawableName("drawable:ft_red"), "prefix");
        Assert.eq("ft_blue", AskMedia.drawableName("ft_blue"), "bare");
        Assert.eq("", AskMedia.drawableName(null), "null");
        Assert.eq("", AskMedia.drawableName("null"), "null str");
        Assert.eq("", AskMedia.drawableName("media:topic.webp"), "pack not drawable");
        Assert.eq("topic.webp", AskMedia.packFileName("media:topic.webp"), "pack file");
        Assert.eq("", AskMedia.packFileName("media:../x.webp"), "no parent path");
        Assert.eq("topic.webp", AskMedia.rasterFileName("topic.svg"), "svg raster");
        Assert.isTrue(AskMedia.hasName("ft_red"), "has");
        Assert.isTrue(AskMedia.hasName("media:topic.webp"), "has pack");
        Assert.isTrue(!AskMedia.hasName(""), "empty");

        Question pic = new Question(
                "ft.t.col.red", "picture", "Tap the red one", "",
                Arrays.asList("red", "blue", "yellow"), "red", null, 2,
                Collections.singletonList(RenderFormat.CHOICE), null,
                "", Arrays.asList("ft_red", "ft_blue", "ft_yellow"));
        Assert.isTrue(pic.hasChoiceMedia(), "hasChoiceMedia");
        pic.validate();

        Question bad = new Question(
                "x", "picture", "Tap", "",
                Arrays.asList("a", "b"), "a", null, 1,
                Collections.singletonList(RenderFormat.CHOICE), null,
                "", Collections.singletonList("ft_red"));
        try {
            bad.validate();
            Assert.isTrue(false, "should reject media length mismatch");
        } catch (IllegalStateException e) {
            Assert.isTrue(e.getMessage().contains("choiceMedia"), "mismatch msg");
        }

        System.out.println("AskMediaTest OK");
    }
}
