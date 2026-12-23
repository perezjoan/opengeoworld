# Relief.js in this repository

`engine/`, `world-config/` and `tools/` are copies of the packages of the same name in
[Relief.js](https://github.com/perezjoan/reliefjs), at commit `8aa2da67edaad9d1c5cf81086021e41d9b49bb82` (package version 0.1.0).
They are copied because Relief.js is not on npm.

## Added here

Two optional settings, off unless a scene uses them (marked in the data types):

- **Edge fog** (`edgeNear`, `edgeFar` of the fog component): the border of a bounded world fades into
  the sky. In `space/components/fog/`, `internal/fog/fog.js`, `internal/utils/globals/shared.js`,
  `internal/xtend/index.js`, `internal/xtend/override/{fog_pars,midfog}.glsl.ts` and
  `space/components/terrain/shaders/biplanar/{diffuse,lighting}.js`.
- **Look of the light** (`color`, `ambient`, `toneMapping`, `exposure` of the lighting component). In
  `space/components/lighting/lighting-data.ts` and `internal/lighting/wrapper.js` (`applyLook`).

Nothing else is changed: keep it that way, and put what is only for OpenGeoWorld in `apps/world`.

## Update

Replace the three folders by those of the newer commit, add the two settings again (unless Relief.js
has them by then), change the commit above, then run `install`, `check`, `engine:check`,
`engine:test`, `tools:test` and `build`. The build stops if a file listed in
`apps/world/scripts/copy-engine-assets.mjs` no longer exists.
