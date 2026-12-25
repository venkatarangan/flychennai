# FlyChennai prompt history

This file records the user's inputs to the FlyChennai project so the project can be restarted in a future session. It is dated 2026-12-24. Personal details (names, emails, account names and session links) are excluded on purpose. The user's wording is quoted verbatim in blockquotes.

## 1. Initial prompt

> Can I ask you to build a flying simulator for me. It is called FlyChennai. Part of my mangoidiots.com games offerings, the dns eventually will be flychennai.mangoidiots.com. I will host it in github as pages. use the most efficient 3d gaming engine for the same. use opus for all the initial design, planning. then use sonnet model to build. use haiku were they will do.
>
> I want you to use openstreetmap.org and other public data sources. I want to be able to fly over my city, chennai in a small drone, and be able to look down the city as reasonable height for which data is available. i should be able to turn, increase speed, decrease speed and where possible go up and down. i should be able to control the time of the day in some presets. i should be able to save the game and continue, store the data and trips in local browser. be able to export as a json file and then import. i want to start from marina beach (east) and fly. a reasonable radius of the city is enough.
>
> Ask me for any clarifications. store the prompt, and responses from me in a markdown for future reference. dont store any PII even if  i share them to you here.
>
> once you built everything and I approve, you can copy the files to my local machine c:\devtemp\flychennai.

## 2. Clarifications

| Question | Options offered | Answer |
|---|---|---|
| How much of Chennai should FlyChennai cover? The distances are measured from Marina Beach. | 15 km, recommended (about 580,000 buildings, reaches the airport); 10 km (about 275,000 buildings, no airport); 20 km (about 900,000 buildings, largest download) | 15 km (Recommended) |
| What should the city look like from the drone? | Hybrid, recommended (satellite colours for the ground, with crisp roads, water, parks and 3D buildings from map data); Stylised model city; Satellite first | Hybrid (Recommended) |
| Which devices should it work well on? | Desktop and mobile, recommended (keyboard plus on-screen joysticks, automatic detail); Desktop only | Desktop and mobile (Recommended) |
| Beyond free flight, save/continue, trips and time of day, which extras do you want in the first version? | Landmark discovery; Tamil and English names; Minimap and jump-to; Drone and wind sound | Landmark discovery, Tamil and English names, Minimap and jump-to, Drone and wind sound |

## 3. Messages sent during the work

1. > any reason why openstreetmap is blocked, is it because you are running in the cloud
   - Outcome: yes, the cloud session could only reach an approved list of hosts.
2. > I have given full network access now, you can use it if you wish
   - Outcome: three OpenStreetMap hosts were added to the session's allowed list (overpass-api.de, download.geofabrik.de, www.openstreetmap.org) and approved by the user.
3. > launch an agent in haiku to give me the prompt I gave, and all my inputs so far as a markdown for me to safe for a future session.
   - Outcome: this file.

4. > Should i leave my machine ON or not needed?
   - Outcome: not needed; the work runs in the cloud. The computer is only needed for the final copy.
5. > set up the github repository early
   - Outcome: a private GitHub repository was created and work is pushed to its `main` branch.

6. > Approve FlyChennai
   - Outcome: version 1.0.0 was approved after a private preview. Next: copy the files to the local machine and switch on GitHub Pages.

7. > for version 1, this is too good. let us try a next version. give me couple of choices to change the drone appearance, the wind sound and make the sound variable and soothing. also currently there are hardly a few places named, can you add more landmarks, long stretches go without landmarks, only that adds fun and make the game playing interesting. ensure there is speed control. add more satellite images for realistic ground and buildings. if you need more permissions ask me. is this a doable plan
   - Outcome: judged doable. Three imagery hosts were approved for checking (api.openaerialmap.org, tiles.openaerialmap.org, services.arcgisonline.com). OpenAerialMap has nothing for Chennai. Esri World Imagery has 0.31 m imagery at the point checked in Mylapore, dated 4 March 2026; it needs a free ArcGIS key and must be streamed live, not copied into the project. A version 2 plan was proposed.

8. > a query, does the end-user need the argis key as well or can we use it to download and put in our github repo
   - Answer: players need no key, but Esri's terms do not allow storing its photos in the repository. Free ISRO images (5.8 m) can be stored.

9. > Use free ISRO images
   - Outcome: version 2 started, with ISRO LISS-IV images kept in the repository and no live satellite service. The download needs a personal registration at ISRO; steps are in `docs/ISRO-IMAGES.md`.

10. > when you need them, use the attached images as the project logo and social media preview image. use the byline here as the project byline and for writing an about page, readme and other docs.
   - Two images attached, kept in `docs/brand/`. Byline: "A free drone flight simulator".

11. > While you are at it, here is the terms and conditions of ISRO data, can you confirm it is free for me to use and for us to put it in a public github repo.
   - The full Bhoonidhi licence text was pasted; it is not copied here (link in `docs/ISRO-IMAGES.md`). Answer: yes for LISS-IV, with the credit ISRO-IRS, never selling the original data, and using Bhoonidhi rather than Bhuvan.

12. > keep building, we will add the ISRO data in the next version, while i get it for.
   - Outcome: version 2 ships without ISRO images. The import tool and the game's support for sharper images stay ready for the next version.

13. > make the auto as the default drone that gets loaded. reduce the rotors a bit so that the auto looks more cool.
   - Outcome: auto is the default. Its rotors, motors and arms are about a third smaller and closer in, and the auto itself is about a third larger.

14. > for the isro data, i see these in the site, guide me what to enter.
   - Nine screenshots of the ISRO search form. The exact values are now in `docs/ISRO-IMAGES.md`, step 2.

15. > what do I do now
   - Screenshot of eight ISRO search results. Advice: do not add them all; search January to May 2025 and then 2024 for a clear scene ending in 102_64, with 14 February 2026 as the fallback.

16. > Keep Sea breeze
   - Outcome: Sea breeze stays the default sound, after three samples were sent.

17. > how about this
   - Screenshot of five ISRO results from 2025. Advice: download both scenes of 15 March 2025 (042910_102_64).

18. > write the update isro instruction markdown for what we did now
   - Outcome: `docs/ISRO-IMAGES.md` rewritten as one guide with the form values, search results and chosen scenes.

19. > once you are done, everything is published, give me a handover markdown as well, incase I need to continue this on a different pc.
   - To do after version 2 is finished and published: `docs/HANDOVER.md`.

20. > I have uploaded ISRO data, but for now, we don't need to work on it. I will also publish this only later, not now. Would like to test this version thoroughly while it is in private. ensure you have the logo, social preview added to the repo and used in the github pages and documentation. i have a paid account, so github pages should work in private repo too.
   - Outcome: ISRO files left for the next version. Version 2 is tested as a private preview and not published. Logo and social picture are in the README too.

21. > whats the dns entry I should do in cloudflare, should i enable or disable proxy.
   - Answer: a CNAME record from `flychennai` to the account's github.io address, proxy off (DNS only), added after the domain is entered in GitHub Pages. Steps are in the README.

22. > once everything is ready, you can publish it. ensure there are no pii of mine anywhere in github entirely in this repo.
   - Checked: all files and their history, commit authors, commit messages, images, release text, and the text files in the ISRO zips. Only the first commit, made on GitHub, carried a personal name.

23. > Remove my name
   - Outcome: the commit history on `main` was rewritten without the personal name. No files changed, but every commit has a new ID, so older copies of the repository must be downloaded again.

24. > give me a local zip file with the handover
   - Outcome: a zip of the whole project, its Git history and the handover guide.

25. > Do a fix. Once I fly over a place the details of the place card appears for too long, show it only for a few seconds, if I press and hold on it it can keep showing. And on the control card where you have joy stick give the option to change the drone designs and sound change. Also when I change the altitude the visual below is not changing correctly.
   - Outcome (2.0.1): the card shows for 3.5 seconds and stays while held. Drone and Sound buttons on the speed panel. The camera tips down with height, climbing is faster high up, trees no longer vanish, shadows have no hard edge, and the minimap widens with height.

26. > Can you add a feature to hide all controls when flying after some time so that more of the view can be seen in mobile. How do you propose to do
27. > Even when my finger is navigating other controls can fade away. Come back when I press elsewhere. What do you suggest
28. > Go ahead.
   - Outcome (2.1.0): on phones and tablets the controls fade after 5 seconds, or after 3 seconds of steering. A tap on the view brings them back. Both sticks work while hidden. A switch in Settings turns it off.

29. > All fine. The landmark detail cards can hide away a bit sooner. Give controls to set these behaviours in settings.
   - Outcome (2.1.1): cards go after 2.5 seconds. Settings has the time before controls hide, whether they hide while steering, and how long place cards stay.

30. > How about we adding road names and street names where the street is long enough to show. Will it add clutter. What do you think. It can go away as we fly higher.
31. > Go ahead, add road names this way
32. > The road names can be in a slightly smaller font size.
   - Outcome (2.2.0): names lie along the roads, a few at a time. Small streets show below about 80 m and main roads up to about 250 m. Settings can show all roads, main roads only, or none. Letters made 15% smaller.
33. > English alone is fine. Have a setting to turn off road names. Remember all the preferences and settings between launches.
   - Outcome (2.2.0): road names are in English (Tamil only when place names are set to Tamil). Settings, Road names, Do not show turns them off. The camera distance and the map direction are now remembered too, and Continue no longer brings back an older time of day or camera.
34. > How do I get stop flying and just look over a place.
35. > How about long on a place or double tap over a place to stop flying. Also the initial tap to view info card can fade away after some time.
   - Outcome (2.3.0): a double tap on the city stops the drone, and another flies on at the same speed. Press and hold also stops it. The tips card at the start of a first flight fades after 14 seconds.
36. > Also how about a serendipitous flying over a landmark place option. Also long press on a landmark card shows option to read the Wikipedia entry for it and to copy the location as a url for sharing.
   - Outcome (2.3.0): "Surprise me" flies slowly round a place picked by chance until the player steers. Holding a place card, or a place's name over the city, opens a page to read about it on Wikipedia, copy a Google Maps link or a FlyChennai link, and fly round it.

37. > Make the whole app and pages public and live.
   - Go-ahead to publish the website. Waiting for GitHub Pages to be switched on in the repository settings; then the deploy workflow is run by hand. The repository itself stays private.
38. > In the landmark card users won't know you can tap to go to Wikipedia or copy url. Add a button to indicate more options or something less intrusive.
   - Outcome (2.3.1): place cards show a small "More" with an arrow, and a tap anywhere on the card opens the page for the place.
39. > Ok. I will do it once I reach my pc
   - About switching on GitHub Pages.
40. > Can you add a feature where I can search for a place or landmark or road and fly to that from here in normal speed on cruise. This should be a search icon in the top right controls in the same row as hamburger menu. Also if I double click on a landmark name it can fly to that place and stop. Will it cause confusion.
   - Answer: little risk of confusion with a simple rule. Double tap a name to go there, double tap anywhere else to stop, and any double tap on the way stops.
   - Outcome (2.4.0): search button first in the top row; places, areas and roads; flight at cruise speed that stops there.
41. > github actions published.
   - Pages was switched on by the owner. The deploy workflow was then run and finished green: version 2.4.0 is published.
42. > Publish when I say
   - New versions go to GitHub and the private preview first. The deploy workflow is run only when the owner asks.
43. > give me a full download
   - Sent as a zip: code, map data, documents and the built website.
44. > everything looks good. can you organize the settings screen to be grouped into neat categories for easier access. also put a mangoidiots logo at the settings screen and the about has to be a separate item for easier spotting.
   - Outcome (2.5.0): five groups (City view, Names over the city, Flying, Drone and sound, On the screen), the logo in the top bar of Settings, and About as its own row in the menu and in Settings.
45. > once done publish.
   - Version 2.5.0 published to the website.
46. > then can you work on a new version v3.0 separate from the current for me to test with the isro maps, only if I like and after my approval it can be published. if I dont like it can be deleted. also while you are building the v3.0, the current version should not be disturbed and should be available for everyone without any breakage or code confusion.
   - Version 3.0 is built on the branch `v3-isro` with its own private preview. `main` stays the live version. Publish only after approval; otherwise delete the branch.
47. > launch an agent to check: I am not seeing the grouped settings in either in 2.5 or in 3.0, what happened?
   - Cause: the page behind the Settings button was grouped, not the first screen that the menu button opens.
   - Outcome (2.5.1): that first screen, now called Menu, has the groups Go somewhere, My flights, Settings and help, and My data, with the logo in its top bar and About as its own row.
48. > launch an agent: are you sure 3.0 uses isro data, where is the clear visible improvement from 2.5 with isro data, or is this not adding any value, what is your assessment?
   - Checked by an independent agent on the test version 3.0.
   - Finding: the data is real, clearly better on the satellite map, hardly visible in flight.
49. > Publish 2.5.1
   - Published.
50. > Add satellite map only
   - Outcome (2.6.0): the Map / Satellite switch with the ISRO detail came into the current version. The rest of version 3.0 (new ground colours) was left out.

## 4. Requirements at a glance

- Project name: FlyChennai, part of the mangoidiots.com games offerings.
- Planned domain: flychennai.mangoidiots.com.
- Hosting: GitHub Pages.
- Engine: the most efficient 3D gaming engine for the browser.
- Models: Opus for initial design and planning, Sonnet for building, Haiku for simple tasks.
- Map data: OpenStreetMap and other public data sources.
- Area: Chennai, about 15 km around Marina Beach, which is the start point (east coast).
- Look: hybrid, with satellite-style ground colours, crisp roads, water, parks and 3D buildings from map data.
- Flight: a small drone that can turn, speed up, slow down, and climb or descend where data allows.
- Time of day: selectable presets.
- Saving: save and continue, with data and trips stored in the local browser.
- Portability: export to a JSON file and import it back.
- Devices: desktop and mobile (keyboard plus on-screen controls, automatic detail).
- Extras: landmark discovery, Tamil and English names, minimap with jump-to, drone and wind sound.
- Delivery: once built and approved, copy the files to c:\devtemp\flychennai on the user's machine.
- Record keeping: store the prompt and the user's responses in Markdown; do not store personal information.

## 5. To restart in a new session

Paste sections 1 and 2 as the opening message so the clarifying questions do not need to be asked again. First allow the three OpenStreetMap hosts (overpass-api.de, download.geofabrik.de, www.openstreetmap.org) in the session's network settings.
