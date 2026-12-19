package net.clevertree.quizgate.core;

/**
 * Curriculum media refs for picture / prompt asks.
 * <ul>
 *   <li>{@code drawable:name} or bare drawable name — APK resource (first-touch)</li>
 *   <li>{@code media:filename.webp} — pack-hosted file under {@code media/}</li>
 * </ul>
 */
public final class AskMedia {
    private AskMedia() {}

    /** Strip optional {@code drawable:} prefix; empty if unset or pack-hosted. */
    public static String drawableName(String ref) {
        if (ref == null) return "";
        String s = ref.trim();
        if (s.isEmpty() || "null".equalsIgnoreCase(s)) return "";
        if (isPackMedia(s)) return "";
        if (s.regionMatches(true, 0, "drawable:", 0, 9)) {
            s = s.substring(9).trim();
        }
        return s;
    }

    /** Pack-relative file name from {@code media:filename}; empty otherwise. */
    public static String packFileName(String ref) {
        if (ref == null) return "";
        String s = ref.trim();
        if (s.isEmpty() || "null".equalsIgnoreCase(s)) return "";
        if (!s.regionMatches(true, 0, "media:", 0, 6)) return "";
        String name = s.substring(6).trim();
        if (name.isEmpty() || name.contains("..") || name.contains("/") || name.contains("\\")) {
            return "";
        }
        return name;
    }

    public static boolean isPackMedia(String ref) {
        return !packFileName(ref).isEmpty();
    }

    public static boolean hasName(String ref) {
        return !drawableName(ref).isEmpty() || isPackMedia(ref);
    }

    /** Device decode prefers raster; SVG stays for web / later tablet support. */
    public static String rasterFileName(String fileName) {
        if (fileName == null || fileName.isEmpty()) return "";
        String lower = fileName.toLowerCase();
        if (lower.endsWith(".svg")) {
            return fileName.substring(0, fileName.length() - 4) + ".webp";
        }
        return fileName;
    }

    public static boolean isRasterName(String fileName) {
        if (fileName == null) return false;
        String lower = fileName.toLowerCase();
        return lower.endsWith(".webp") || lower.endsWith(".png")
                || lower.endsWith(".jpg") || lower.endsWith(".jpeg");
    }
}
