package net.clevertree.quizgate.core;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

public final class QuestionPicker {
    /** Ask ids remembered for the variety cooldown (excluded while the pool is big enough). */
    static final int RECENT_IDS = 8;
    /** Last N picked templates are down-weighted (not excluded). */
    static final int RECENT_TEMPLATES = 2;
    /** Pools this small are left alone (tiny test / single-topic packs). */
    static final int COOLDOWN_MIN_POOL = 8;
    /** Divisor for a repeat of the latest template (the one before uses half). */
    static final int TEMPLATE_DOWNWEIGHT = 4;

    private final ArrayDeque<String> recentIds = new ArrayDeque<>();
    private final ArrayDeque<String> recentTemplates = new ArrayDeque<>();
    private RenderFormat lastFormat;
    private final Catalog catalog;
    private final Random random;
    private String preferredFirstId;
    /** When set, always use this format (ADB / screenshots / tests). */
    private RenderFormat forcedFormat;

    public QuestionPicker(Catalog catalog, Random random) {
        this.catalog = catalog;
        this.random = random;
    }

    /** For ADB/dev: force the first question id if present in catalog. */
    public QuestionPicker preferFirst(String id) {
        this.preferredFirstId = id;
        return this;
    }

    /** Force render format (e.g. {@link RenderFormat#EQUATION} for digit-pad e2e). */
    public QuestionPicker preferFormat(RenderFormat format) {
        this.forcedFormat = format;
        return this;
    }

    public PresentedQuestion first() {
        Question q;
        if (preferredFirstId != null) {
            q = catalog.byId(preferredFirstId);
            if (q == null) q = pick(catalog.all());
        } else {
            q = pick(catalog.all());
        }
        return present(q);
    }

    public PresentedQuestion nextDifferent(String excludeId) {
        List<Question> pool = new ArrayList<>();
        for (Question q : catalog.all()) {
            if (!q.id.equals(excludeId)) pool.add(q);
        }
        Question q = pool.isEmpty() ? catalog.byId(excludeId) : pick(pool);
        return present(q);
    }

    /**
     * After a child skip: different catalog item when possible, soft bias toward
     * easier ask formats ({@link RenderFormat#TRUE_FALSE}/{@link RenderFormat#CHOICE})
     * and a different op-kind — never a fixed sequence.
     */
    public PresentedQuestion nextAfterSkip(Question previous, RenderFormat previousFormat) {
        String excludeId = previous == null ? "" : previous.id;
        String prevOp = opKind(previous);
        List<Question> pool = new ArrayList<>();
        List<Question> differentOp = new ArrayList<>();
        for (Question q : catalog.all()) {
            if (q.id.equals(excludeId)) continue;
            pool.add(q);
            if (!opKind(q).equals(prevOp)) differentOp.add(q);
        }
        List<Question> use = pool;
        if (!differentOp.isEmpty() && random.nextInt(100) < 65) {
            use = differentOp;
        }
        Question q = use.isEmpty()
                ? (previous != null ? previous : pick(catalog.all()))
                : pick(use);
        RenderFormat format = chooseFormatAfterSkip(q, previousFormat);
        PresentedQuestion out = MathPresentation.present(q, format, random);
        lastFormat = out.format;
        return out;
    }

    PresentedQuestion present(Question q) {
        RenderFormat format = chooseFormat(q);
        PresentedQuestion out = MathPresentation.present(q, format, random);
        lastFormat = out.format;
        return out;
    }

    /**
     * Variety-aware pick. Pack shares (mix_ask_pct / mix_weights) are preserved by
     * choosing the pack by weight mass first; inside a pack, recently shown ids are
     * skipped and repeats of the last templates are down-weighted. The pool is never
     * emptied, and small pools are untouched.
     */
    Question pick(List<Question> pool) {
        if (pool == null || pool.isEmpty()) {
            throw new IllegalStateException("empty question pool");
        }
        List<Question> use = pool;
        if (pool.size() > COOLDOWN_MIN_POOL) {
            Map<String, List<Question>> byPack = new LinkedHashMap<>();
            for (Question q : pool) {
                String pack = CurriculumIds.fromQuestionIdOr(q.id, "?");
                List<Question> g = byPack.get(pack);
                if (g == null) {
                    g = new ArrayList<>();
                    byPack.put(pack, g);
                }
                g.add(q);
            }
            if (byPack.size() > 1) use = pickGroupByMass(byPack);
        }
        Question q = use.size() > COOLDOWN_MIN_POOL ? pickCooled(use) : pickWeighted(use);
        remember(q);
        return q;
    }

    private List<Question> pickGroupByMass(Map<String, List<Question>> byPack) {
        long total = 0L;
        for (List<Question> g : byPack.values()) total += mass(g);
        if (total <= 0L) {
            List<List<Question>> all = new ArrayList<>(byPack.values());
            return all.get(random.nextInt(all.size()));
        }
        long ticket = nextLong(total);
        long acc = 0L;
        List<Question> last = null;
        for (List<Question> g : byPack.values()) {
            acc += mass(g);
            last = g;
            if (ticket < acc) return g;
        }
        return last;
    }

    private static long mass(List<Question> g) {
        long m = 0L;
        for (Question q : g) m += Math.max(0, q.weight);
        return m;
    }

    private Question pickCooled(List<Question> pool) {
        List<Question> fresh = new ArrayList<>(pool.size());
        for (Question q : pool) {
            if (!recentIds.contains(q.id)) fresh.add(q);
        }
        if (fresh.isEmpty()) fresh = pool;
        long total = 0L;
        long[] w = new long[fresh.size()];
        for (int i = 0; i < w.length; i++) {
            Question q = fresh.get(i);
            long base = Math.max(1, q.weight) * 8L; // headroom so weight-1 asks can be down-weighted
            base = Math.max(1L, base / templateDivisor(q.effectiveTemplate()));
            w[i] = base;
            total += base;
        }
        long ticket = nextLong(total);
        long acc = 0L;
        for (int i = 0; i < w.length; i++) {
            acc += w[i];
            if (ticket < acc) return fresh.get(i);
        }
        return fresh.get(fresh.size() - 1);
    }

    /** Latest pick's template → 1/4 weight, the one before → 1/2 (both → 1/8). */
    private long templateDivisor(String template) {
        long div = 1L;
        long factor = TEMPLATE_DOWNWEIGHT;
        java.util.Iterator<String> it = recentTemplates.descendingIterator();
        while (it.hasNext()) {
            if (template.equals(it.next())) div *= factor;
            factor = Math.max(2L, factor / 2);
        }
        return div;
    }

    private void remember(Question q) {
        if (q == null) return;
        recentIds.remove(q.id);
        recentIds.addLast(q.id);
        while (recentIds.size() > RECENT_IDS) recentIds.removeFirst();
        recentTemplates.addLast(q.effectiveTemplate());
        while (recentTemplates.size() > RECENT_TEMPLATES) recentTemplates.removeFirst();
    }

    /** First-access pad asks: never two digit-pad (equation) asks in a row when other formats exist. */
    private List<RenderFormat> withoutRepeatedPad(Question q, List<RenderFormat> allowed) {
        if (lastFormat != RenderFormat.EQUATION || !"access".equals(q.type)
                || allowed.size() < 2 || !allowed.contains(RenderFormat.EQUATION)) {
            return allowed;
        }
        List<RenderFormat> out = new ArrayList<>(allowed);
        out.remove(RenderFormat.EQUATION);
        return out;
    }

    private RenderFormat chooseFormat(Question q) {
        if (forcedFormat != null) return forcedFormat;
        // Deterministic ADB / force_qid smoke: stay on equation + digit/MC entry.
        if (preferredFirstId != null) return RenderFormat.EQUATION;
        List<RenderFormat> allowed = RenderFormat.allowedFor(q);
        if (allowed.isEmpty()) return RenderFormat.EQUATION;
        allowed = withoutRepeatedPad(q, allowed);
        if (allowed.size() == 1) return allowed.get(0);
        return allowed.get(random.nextInt(allowed.size()));
    }

    /**
     * Soft post-skip format mix (approx): prefer easy + different, sometimes easy
     * again, sometimes any different, rarely full random including previous.
     */
    RenderFormat chooseFormatAfterSkip(Question q, RenderFormat previousFormat) {
        if (forcedFormat != null) return forcedFormat;
        if (preferredFirstId != null) return RenderFormat.EQUATION;
        List<RenderFormat> allowed = new ArrayList<>(RenderFormat.allowedFor(q));
        if (allowed.isEmpty()) return RenderFormat.EQUATION;
        allowed = new ArrayList<>(withoutRepeatedPad(q, allowed));
        if (allowed.size() == 1) return allowed.get(0);

        List<RenderFormat> easy = new ArrayList<>();
        List<RenderFormat> easyDifferent = new ArrayList<>();
        List<RenderFormat> anyDifferent = new ArrayList<>();
        for (RenderFormat f : allowed) {
            boolean easyFmt = f == RenderFormat.TRUE_FALSE || f == RenderFormat.CHOICE;
            if (easyFmt) easy.add(f);
            if (f != previousFormat) anyDifferent.add(f);
            if (easyFmt && f != previousFormat) easyDifferent.add(f);
        }
        int roll = random.nextInt(100);
        if (roll < 55 && !easyDifferent.isEmpty()) {
            return easyDifferent.get(random.nextInt(easyDifferent.size()));
        }
        if (roll < 75 && !easy.isEmpty()) {
            return easy.get(random.nextInt(easy.size()));
        }
        if (roll < 90 && !anyDifferent.isEmpty()) {
            return anyDifferent.get(random.nextInt(anyDifferent.size()));
        }
        return allowed.get(random.nextInt(allowed.size()));
    }

    /** Coarse math family from symbolic text — add / subtract / multiply / other. */
    public static String opKind(Question q) {
        if (q == null || q.symbolic == null) return "other";
        String s = q.symbolic;
        if (s.indexOf('×') >= 0 || s.contains(" x ") || s.contains(" X ")) return "multiply";
        if (s.indexOf('-') >= 0) return "subtract";
        if (s.indexOf('+') >= 0) return "add";
        return "other";
    }

    /** Uniform among equal weights; lower {@link Question#weight} stays rarer as the pool grows. */
    Question pickWeighted(List<Question> pool) {
        if (pool == null || pool.isEmpty()) {
            throw new IllegalStateException("empty question pool");
        }
        long total = 0L;
        for (Question q : pool) total += q.weight;
        if (total <= 0L) return pool.get(random.nextInt(pool.size()));
        long ticket = nextLong(total);
        long acc = 0L;
        for (Question q : pool) {
            acc += q.weight;
            if (ticket < acc) return q;
        }
        return pool.get(pool.size() - 1);
    }

    private long nextLong(long bound) {
        if (bound <= 0L) return 0L;
        if (bound <= Integer.MAX_VALUE) return random.nextInt((int) bound);
        // Rare: huge weight sums — fall back to rejection sampling via doubles.
        return (long) (random.nextDouble() * bound);
    }
}
