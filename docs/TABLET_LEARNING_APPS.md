# Tablet learning apps (SM-X210)

Install when the tablet is connected (USB preferred: `SERIAL=R95YA000ARX`). Do **not** force-stop QuizGate; after sideloads run `SERIAL=… ./scripts/ensure_a11y.sh`.

Automated helper: [`../scripts/install_learning_apps.sh`](../scripts/install_learning_apps.sh) (downloads APKs to `build/learning-apks/`, then `adb install -r`).

## Priority — install first

| App | Why | Install source (prefer order) |
|-----|-----|-------------------------------|
| **GCompris** | Offline suite ages ~2–10; math, reading, mouse skills; no ads | 1) Official arm64 APK · 2) F-Droid `net.gcompris.full` · 3) [Play](https://play.google.com/store/apps/details?id=net.gcompris.full) |
| **Curious Reader** | Literacy container; ad-free nonprofit | [Play `org.curiouslearning.container`](https://play.google.com/store/apps/details?id=org.curiouslearning.container) |
| **Feed The Monster (US English)** | Phonics / letter play; ad-free | [Play `com.eduapp4syria.feedthemonsterENGLISH`](https://play.google.com/store/apps/details?id=com.eduapp4syria.feedthemonsterENGLISH) |

### Direct links

- GCompris site: https://gcompris.net/downloads-en.html  
- GCompris arm64 APK (26.2): https://download.kde.org/stable/gcompris/qt/android/GCompris-Android-release-signed-aligned-arm64-v8a-dl-26.2.apk  
- GCompris F-Droid: https://f-droid.org/packages/net.gcompris.full/  
- Curious Learning: https://www.curiouslearning.org/ · resources / GitHub via their site  
- Curious Learning on Play (developer): search “Curious Learning Org” on Play

Play-only apps need either `adb install` of a Play-downloaded APK, `bundletool`, or manual Play install on-device (tablet signed into a parent Google account).

## Other strong candidates (ages ~4–7, low junk)

| App | Notes | Source |
|-----|-------|--------|
| **LetterBox** | Offline letter↔picture; no ads/net | [F-Droid](https://f-droid.org/packages/ch.cryptobit.letterbox/) |
| **Learning Memory** | Numbers/letters memory; offline | [F-Droid](https://f-droid.org/packages/eu.quelltext.memory/) |
| **12345 – Learn Counting** | Picture counting; offline | [F-Droid](https://f-droid.org/packages/eu.quelltext.counting/) |
| **Rechenzwerge** | Early counting/math; no ads/tracking | [F-Droid](https://f-droid.org/packages/de.happybuers.rechenzettel/) |
| **Khan Academy Kids** | Broad preschool curriculum; free, no IAP | [Play](https://play.google.com/store/apps/details?id=org.khankids.android) |
| **ScratchJr** | Creative coding for young kids | [Play](https://play.google.com/store/apps/details?id=org.scratchjr.android) |
| **Wikipedia** / **Kiwix** | Offline reading (older / parent-guided) | Play / F-Droid Kiwix |

Prefer **F-Droid / official APK** when the goal is zero ads and offline. Prefer **Play** when the publisher only ships there (Curious Learning, KA Kids).

## After install

```bash
SERIAL=R95YA000ARX ./scripts/ensure_a11y.sh
adb -s "$SERIAL" shell pm list packages | rg -i 'gcompris|curious|feedthemonster|letterbox|khankids|scratchjr'
```

Add each new LAUNCHER app to the ClevOS/QuizGate **daily-apps QA matrix** when testing the device drawer later.
