# CapriCore branding

The approved CapriDesign logo consists of a green lightning bolt with a red extruded edge and the CapriCore wordmark. Use `assets/default/brand/capricore-wordmark.svg` for the full lockup and `assets/default/brand/capricore.svg` for the standalone icon. The application icon is centered on a transparent square canvas. The Windows setup and update windows and the Android app use the transparent raster version in `assets/default/brand/capricore-wordmark.png`.

Regenerate the checked-in Windows icon and PNG from the vector:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools/assets/build-app-icon.ps1
```

`assets/default/icon-source.png` supplies native window and notification icons. `assets/default/app.ico` contains 16, 24, 32, 48, 64, 128 and 256 pixel frames, and supplies the tray and compiled Windows launchers. Setup, the installed app, uninstall and private Electron identity must be rebuilt from those assets. Existing desktop identity receipts include the ICO hash, so normal startup regenerates an outdated private executable.

The floating restore chip and renderer favicons use the allowlisted SVG. Character portraits, animation frames and headpat artwork are separate assets.

Remote Discord Rich Presence artwork is stored in Discord's Developer Portal, not in the application package. Upload the generated PNG there to change an existing remote image asset; local icon replacement does not modify that account setting.
