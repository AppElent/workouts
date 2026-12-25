# Saved session image, 25 December 2026

Chromium headless, local offline fixture, web renderer from 47279593.
Bundled the actual sessionImage and renderSessionPng functions with both
message catalogs. Used 42 minutes 59.999 seconds, 12 verified working sets,
a private name and note, and a 987 kg load. Decoded both data URLs and
walked the PNG chunks by length. Both files contain only IHDR, IDAT and
IEND. Neither contains the private markers. The visible fields match the
[design](../../../designs/app/share_final.md).

[English](1728en.png) · [Dutch](1728nl.png)

## Signed-in development checks

Shared dev, test account, 25 December. Web preview showed 40 min and one
working set in English and Dutch. Cancel returned to the saved session.
The Dutch download completed as session.png (34,976 bytes).

On the iPhone 17 Pro simulator (iOS 27, light, English), requesting a fixed
bitmap size left unused transparent space because the SVG drew into its view
bounds. Exporting at the mounted size filled the [preview](app1728-preview.png).
The [actual PNG](app1728-ios.png) from the share sheet was 1062 × 597.
EXIF contained orientation, resolution, color space and pixel dimensions.
There were no session names, exercises, loads, records, account data or dates.
Cancelling the preview and then the system sheet on retry returned to the same
saved summary. The session-images cache was empty after dismissal.
