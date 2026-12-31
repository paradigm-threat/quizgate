package net.clevertree.quizgate.core;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.IOException;
import java.util.HashSet;
import java.util.Set;

/**
 * Persistent set of closed calendar days that have been successfully upserted
 * to the tip. One key per line in {@code uploaded_days.txt} under stats/, after a
 * {@link #MARK} header. A ledger written without the current header (older builds uploaded
 * {@code first_try = missed = 0} for every legacy day) reads as empty, so closed days are
 * re-sent once with reconstructed per-question counters; the gateway merges by day.
 */
public final class DayUploadLedger {
    /** Bump when already-uploaded closed days must be re-sent. */
    public static final String MARK = "#v2-first-try";

    private final File file;

    public DayUploadLedger(File statsDir) {
        this.file = new File(statsDir, "uploaded_days.txt");
    }

    public File getFile() { return file; }

    public synchronized Set<String> load() throws IOException {
        Set<String> out = new HashSet<>();
        if (!file.exists()) return out;
        try (BufferedReader br = new BufferedReader(new FileReader(file))) {
            String line = br.readLine();
            if (line == null || !MARK.equals(line.trim())) return out;
            while ((line = br.readLine()) != null) {
                String day = StatsStore.canonicalDayKey(line.trim());
                if (!day.isEmpty()) out.add(day);
            }
        }
        return out;
    }

    public synchronized void markUploaded(String dayKey) throws IOException {
        String day = StatsStore.canonicalDayKey(dayKey);
        if (day.isEmpty()) return;
        Set<String> cur = load();
        if (!cur.add(day)) return;
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();
        File tmp = new File(file.getAbsolutePath() + ".tmp");
        try (FileWriter fw = new FileWriter(tmp, false)) {
            fw.write(MARK);
            fw.write('\n');
            for (String d : cur) {
                fw.write(d);
                fw.write('\n');
            }
        }
        if (!tmp.renameTo(file)) {
            try (FileReader fr = new FileReader(tmp); FileWriter out = new FileWriter(file, false)) {
                char[] buf = new char[4096];
                int n;
                while ((n = fr.read(buf)) >= 0) out.write(buf, 0, n);
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
        }
    }
}
