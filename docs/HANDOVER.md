# FlyChennai handover

Use this to continue the work on another PC, or in a new Claude session. It is written for version 2.5.0.

## Where things stand

| Item | Status |
|---|---|
| Version 1 | Finished and approved. It is commit `917de01`. |
| Version 2 | Published. |
| Website | Published with GitHub Actions on 25 December 2026, version 2.5.0. The custom domain in GitHub is `flychennai.mangoidiots.com`. Later versions go live only when the workflow is run again, and the owner decides when. |
| ISRO images | Uploaded to the GitHub release `isro-source`. Used in version 3, on the branch `v3-isro`, which waits for the owner's approval. `main` is the live version 2.5.0. |

Everything needed is in the GitHub repository. Nothing has to be copied from the old PC.

## Set up a new PC

1. Install [Git](https://git-scm.com) and [Node.js](https://nodejs.org) version 24 or later.
2. Sign in to GitHub on that PC. The repository is private.
3. Copy the project, then start it:

```sh
git clone https://github.com/venkatarangan/flychennai.git
cd flychennai
npm install
npm run dev
```

4. Open the address it prints, normally http://localhost:5173.

If you have the handover zip instead, unzip it, open a terminal in the `flychennai` folder, and run `npm install` and `npm run dev`. The zip includes the Git history, so `git pull` brings in newer changes once you are signed in to GitHub. It does not include the ISRO images or the source data for rebuilding the map.

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs the unit tests |
| `npm run build` | Checks the code and builds the website into `dist` |
| `npm run preview` | Serves the built website on this PC, to test exactly what will be published |

Saves and trips stay in each browser. To move them, use Export my data in the game menu on the old PC, then Import a save on the new one.

## Which document to read

| File | What it holds |
|---|---|
| `README.md` | Features, controls, publishing, domain, credits |
| `docs/DESIGN.md` | How the game and the map files work |
| `docs/DESIGN-V2.md` | What version 2 added: drones, sounds, speed, landmarks, images, logo |
| `docs/ISRO-IMAGES.md` | Which ISRO images were chosen, how to get them, and the terms |
| `tools/data/README.md` | How to rebuild the map |
| `prompt-history.md` | Every request and decision so far, without personal details |

## Publish the website

The website is open to anyone with the address, even while the repository is private.

1. On GitHub: Settings, Pages, Source: GitHub Actions. This is done.
2. For each new version, Actions tab: choose Deploy GitHub Pages, then Run workflow.
3. Follow the domain steps in `README.md`. The Cloudflare record is a CNAME from `flychennai` to the account's github.io address, with the proxy off.
4. Upload `public/social-preview.jpg` under Settings, General, Social preview, for links to the repository itself.

## Rebuild the map

This is needed only when buildings, roads or landmark models change. The finished map is already in `public/data`.

Follow `tools/data/README.md`. The source data is not in the repository. The scripts download it again, a few hundred MB, into `tools/data/cache`. The satellite and map sources change over time, so a full rebuild gives a slightly different map.

After changing places in `tools/data/mk_landmarks.py`, run these in this order: `mk_landmarks.py`, `build_vectors.py`, `build_heights.py`, `build_tiles.py`, `verify.py`. If the heights step is missed, the tiles step stops with a count mismatch.

## Next version: add the ISRO images

1. Download both zips from the GitHub release `isro-source` into a folder outside the project.
2. Prepare the map cache: run `build_all.py`, as described in `tools/data/README.md`. Discard its changes to `public/data` if only the images are wanted.
3. Run the import with both zips:

```sh
python tools/data/build_liss4.py --liss first.zip --liss second.zip
```

4. Read the offset, spread and cloud share it prints. It was tested only on made-up images, so check the result in the game with care.
5. Check that the credit "ISRO-IRS" shows in About and credits.
6. Delete the release `isro-source`. Do this before the repository is ever made public, because the original files must not be shared from here.

## Not tested yet

- Real phones and graphics cards. All testing used a computer without a graphics card, at phone and desktop sizes.
- Sound was measured, not listened to by Claude.
- Game controllers and screen readers.

## Known small flaws

- From below about 40 m, the ground and road markings look soft.
- Balconies and shopfronts are painted on, so they look flat from the side.
- House plots look like plain rectangles from above.
- Large walls can look slightly checkered at night.
- The Auto drone's black top is hard to see against a dark sky.
- The surf has a small notch at one map edge near the beach.
- Metro Phase 2 stations are left out until they are confirmed open.
- The settings for the nearest-place pointer, hiding the controls and place card time are not part of an exported save.
- Only about a third of small streets have a name in the map data, and about one name in seven has Tamil.

## Prompt for a new Claude session

Attach the repository, then paste this:

```
Continue FlyChennai, a browser drone flight simulator over Chennai.
Read docs/HANDOVER.md first, then README.md, docs/DESIGN.md, docs/DESIGN-V2.md and prompt-history.md.
Rules: keep it a static website with no tracking and no requests to other sites. Store no personal
details in the repository. Add my new requests to prompt-history.md. Commit to main and push. Do not
publish the website or make the repository public unless I ask.
Before you change anything, tell me in a few lines where the project stands. My next task is:
```
