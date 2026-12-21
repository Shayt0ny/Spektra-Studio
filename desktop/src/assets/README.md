# Studio brand mark

`spektra-mark.svg` is the editable master: a film gate crossed by a white
incident beam and three restrained spectral bands on a graphite plate.
The palette is cyan, lavender and warm gold; the frame carries the small-size
silhouette, while the bands identify the spectral imaging workflow.

`BrandMark.tsx` uses this file in the workspace, review and About views.
`index.html` uses the same vector as the favicon. From `desktop/`, run
`npm run gen:icons` to regenerate desktop PNG / ICO / ICNS assets with the
installed Tauri CLI. The script requires no ImageMagick, librsvg or network
download. Its staged multi-platform files stay in `build/brand-icons/`;
only desktop files are copied into `src-tauri/icons/`.

Artwork: GPL-3.0-or-later, matching the application.
