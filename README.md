# benjamin-borbe.de

Static homepage: no build step, no dependencies, no third-party requests. Copy the folder to any web server.

- `index.html`: all text and links, readable without JavaScript or WebGL
- `worlds.js`: the ten kinds of world, as data
- `planet.js`: the procedural planet (plain WebGL2)
- `repos.js`: the repositories shown as cities
- `update-repos.sh`: rebuilds `repos.js` from GitHub (needs `gh` and `jq`)
- `fonts.css`: Archivo, embedded (SIL Open Font License)

Append `?seed=4711` for another planet, or `?type=lava` for a certain kind. The default seed is set near the top of `planet.js`.
