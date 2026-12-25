# FlyChennai handover

Version 2.6.3, 25 December 2026.

## State

| Item | Status |
|---|---|
| Website | Live at https://flychennai.mangoidiots.com. A new version goes live only when the workflow is run, and the owner decides when |
| Repository | Public. `main` is the only branch |
| ISRO images | In the satellite map as `public/data/sat5`. The original scenes are not needed; `docs/ISRO-IMAGES.md` says how to get them again |
| Licence | MIT for the code only. After adding or updating a library, add its notice to `public/licences.txt` |
| Next version | Nothing planned |

## Another PC

Install Git and Node.js 24 or later, and sign in to GitHub.

```sh
git clone https://github.com/venkatarangan/flychennai.git
cd flychennai
npm install
npm run dev
```

Saves stay in each browser. Move them with Export my data and Import a save.

## Changing places

After editing `tools/data/mk_landmarks.py`, run in this order: `mk_landmarks.py`, `build_vectors.py`, `build_heights.py`, `build_tiles.py`, `verify.py`. Skipping the heights step makes the tiles step stop with a count mismatch.

## Not tested

- Phones and graphics cards. Testing used a browser on a computer without a graphics card, at phone and desktop sizes
- How the sounds sound to the ear
- Gamepads and screen readers

## Known flaws

- The ground and road markings look soft below about 40 m
- Balconies and shopfronts are painted on
- Large walls can look slightly checkered at night
- The Auto drone's black top is hard to see against a dark sky
- The surf has a small notch at one map edge near the beach
- Metro Phase 2 stations are left out until confirmed open
- Settings kept per browser, such as hidden controls and the satellite map, are not in an exported save
- About a third of small streets have a name in the map data, and one name in seven has Tamil

## Starting a new Claude session

```
Continue FlyChennai, a browser drone flight simulator over Chennai.
Read docs/HANDOVER.md, README.md, docs/DESIGN.md, docs/DESIGN-V2.md and prompt-history.md.
Keep it a static site with no tracking and no requests to other sites. Use public data only and keep the
credits. Store no personal details. Add decisions to prompt-history.md. Commit to main and push.
The repository is public, so nothing private goes in it. Publish the site only when I ask.
My next task is:
```
