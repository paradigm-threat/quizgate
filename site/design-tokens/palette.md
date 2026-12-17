# QuizGate theme tokens

The four themes share identical semantic CSS variables. Toggle them with `<html data-theme="sunshine">`, `sky`, `twilight`, or `contrast`.

Use `--bg`, `--surface`, `--surface-2`, `--text`, `--muted`, `--primary`, `--primary-hover`, `--primary-text`, `--accent`, `--accent-text`, `--coral`, `--outline`, `--success`, and `--shadow`.

The default style uses sky blue, golden yellow, coral, soft cream and navy. The high-contrast theme uses heavier outlines and visible focus indicators. Avoid relying on color alone when communicating quiz answers.

## Public marketing (`site/css/marketing.css`)

The marketing homepage uses a fixed sky / sunshine / coral / navy palette (not `data-theme`):

| Token | Value | Role |
|-------|-------|------|
| `--navy` | `#142B49` | Text, footer, connect card |
| `--blue` | `#175A91` | Links, primary buttons |
| `--sky` | `#E8F5FF` | Soft bands / trust strip |
| `--sunshine` | `#FFE18B` | Step badges, copy button |
| `--coral` | `#F28C7B` | Tag dots / accents |
| `--muted` | `#405975` | Secondary copy |
| `--focus` | `#A52C32` | Focus rings |

App/PWA themes in `themes.css` remain independent; keep marketing and in-app tokens documented separately so neither silently overrides the other.
