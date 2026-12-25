# Saved session image

[Round 1](share_round1.html) · [Selected states](share_final.html)

Keep Repeat primary. A separate Share / Delen button is easier to find than the
edit menu. Use the existing summary actions and web Modal. On the phone show
a scrollable preview with a visible Cancel / Annuleren action. The fixed dark
image uses the phone palette in both themes. Surrounding controls follow the
app and grow with text size. Speak all three fields together.

Only a completed session with elapsed time and verified work qualifies.
No action while editing, loading, on unsaved drafts or when data is missing.
Generate locally on demand, even offline. Disable export until the PNG loads.
Use canvas for Download PNG / PNG downloaden and react-native-svg for
Share image / Afbeelding delen via Expo Sharing. Never capture the screen.
Discard the preview on dismissal. Delete files immediately on failure or iOS
dismissal. Expo reports Android chooser cancellation and selection identically,
so allow five minutes for a recipient to open the file in either case. Retry
cleanup after a restart if the app was killed. On failure return to Share with
“Could not share the image.” / “Afbeelding delen lukt niet.”
Check real share sheet dismissal and file lifetime on both native platforms.
