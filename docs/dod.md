# Definition of Done

Check your own change against each point. Report any unmet point as a blocker.

## Static and private

- No framework, no build step: every file in the site is served as it is in the repository
- No request to another host: no CDN, no web fonts, no analytics, no cookies
- No inline scripts or styles in the HTML; the server's Content-Security-Policy forbids them

## Works for everyone

- All text and links are plain HTML and readable without JavaScript and without WebGL
- The Impressum is reachable by a normal link and complete without JavaScript
- `prefers-reduced-motion` is respected: no camera flight, no lightning, no automatic turning
- Every control works with the keyboard and has a visible focus
- Text stays readable on top of the brightest planet, and in the light theme on the darkest
- Both themes work without JavaScript and without WebGL, and a change of theme moves nothing

## Looks and runs well

- Visual changes are checked in a screenshot at 1440x860 and 390x844, light and dark, not only in code
- No console or shader errors on any planet type
- Rendering stops while the tab is hidden

## Repository

- `make test` passes
- README.md and the notes in docs/ match the change
