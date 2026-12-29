# Widget setup

The widgets show your streak, meals and gym on the home screen and lock screen. They use a free
app called Scriptable. You do not need a paid Apple account.

## Steps

1. Install Scriptable from the App Store.
2. In Saulog OS, tap the flame, scroll down to "Widgets" and tap "Make widget code". The code is
   shown once. Tap "Copy code".
3. Open Scriptable and tap + to make a new script.
4. Open https://raw.githubusercontent.com/FireSmasher/saulog-os/main/scriptable/streak-widget.js
   in Safari, select all, copy, and paste it into the new script.
5. Line 1: replace `PASTE_YOUR_CODE_HERE` with your code. Keep the quotes.
6. Line 2: replace `PASTE_THE_WIDGET_ADDRESS_HERE` with the address ("Copy address"). Keep the quotes.
7. Tap the play button once. You should see the wide widget.
8. Home screen: press and hold, tap Edit, Add Widget, Scriptable, take the wide one. Press and hold
   it, tap Edit Widget and choose your script.
9. Lock screen: press and hold, tap Customize, tap the line over the clock, pick Scriptable, then
   choose your script.

## What a widget shows

Write one of these in "Parameter" (Edit Widget). Empty means `all`.

| Parameter | Shows |
|---|---|
| `all` | streak, meals and gym |
| `streak`, `meals`, `gym` | only that one |
| `streak meals`, `streak gym`, `meals gym` | two of them |
| `week` | this week |
| `past meals`, `past gym`, `past streak` | your history |

All of them work small, wide and big. The face gets more upset through the day until today counts.

## Good to know

- Making a new code switches off the old one. Do this if you lose the code or share it by mistake.
- Keep the code private. Anyone with it can see your streak, calories, workouts and the photo of
  your last meal today.
- iPhone decides how often a widget refreshes: about every 15 minutes, sometimes longer.
- If you are offline, the widget shows the last numbers it got.
- A widget cannot move by itself. That is an iPhone rule.
