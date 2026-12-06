import net.clevertree.quizgate.core.AskPagerPolicy;

public class AskPagerPolicyTest {
    public static void main(String[] args) {
        int w = 1000;
        Assert.isTrue(!AskPagerPolicy.shouldCommit(-100f, w, 0f, true), "10% forward no commit");
        Assert.isTrue(!AskPagerPolicy.shouldCommit(-499f, w, 0f, true), "under 50% no commit");
        Assert.isTrue(AskPagerPolicy.shouldCommit(-500f, w, 0f, true), "50% commits");
        Assert.isTrue(AskPagerPolicy.shouldCommit(-800f, w, 0f, true), "80% commits");
        Assert.isTrue(!AskPagerPolicy.shouldCommit(100f, w, 0f, true), "wrong-sign forward");
        Assert.isTrue(AskPagerPolicy.shouldCommit(500f, w, 0f, false), "50% back commits");
        Assert.isTrue(!AskPagerPolicy.shouldCommit(100f, w, 0f, false), "10% back no commit");
        // Fling toward next even under 50%
        Assert.isTrue(AskPagerPolicy.shouldCommit(-200f, w, -1200f, true), "fling forward commits");
        Assert.isTrue(!AskPagerPolicy.shouldCommit(-200f, w, 1200f, true), "opposite fling ignored");
        Assert.isTrue(!AskPagerPolicy.shouldCommit(-200f, w, -400f, true), "weak fling ignored");
        System.out.println("AskPagerPolicyTest OK");
    }
}
