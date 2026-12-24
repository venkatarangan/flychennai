# Getting ISRO satellite images for FlyChennai

How to find and download the free LISS-IV images of Chennai from ISRO's Bhoonidhi site, and hand them over for the game. Written from an actual search done on 24 December 2026.

**In short:** the images to use are the two dated **15 March 2025**, both scene **042910_102_64**.

| Status | |
|---|---|
| Search on Bhoonidhi | Done |
| Images chosen | Done |
| Images downloaded | Done |
| Zips attached to a GitHub release | Done: release `isro-source`, two zips of 645 MB and 665 MB |
| Images added to the game | Next version, after version 2 |

## Why these images

LISS-IV shows 5.8 metres per pixel. The game's present satellite picture (Sentinel-2) shows 10 metres. Streets, large roofs and open ground will look sharper. Small houses will still be soft.

LISS-IV records green, red and near-infrared, but not blue. So the game will take fine detail from LISS-IV and natural colour from Sentinel-2. This also means an image from an earlier year is fine.

## Step 1: Register

1. Open https://bhoonidhi.nrsc.gov.in and choose **Bhoonidhi Browse & Order**.
2. Choose **Login**, then **Sign Up**, and fill in the form.
3. Keep the password private. The game never needs it.

Use Bhoonidhi, not Bhuvan. Bhuvan is another ISRO site, and its terms do not allow the images to be shared.

## Step 2: Fill in Search-Criteria

Work from top to bottom. Set the dates before the filters, because the filters grey out what is not available for those dates.

**Area of Interest:** choose the **Polygon** tab, enter these values, then press the blue pin button and check that the box sits over Chennai. The values already there are for another part of the country.

| Box | Enter |
|---|---|
| TL_Lat | 13.20 |
| TL_Lon | 80.13 |
| BR_Lat | 12.90 |
| BR_Lon | 80.35 |

**Date range:** 1 January 2025 to 31 May 2025. January to May are the clearest months. October to December is mostly cloud.

**Filters:**

| Filter | Tick |
|---|---|
| Open/Priced | Open_Data |
| Resolution | 5m - 25m (Medium) |
| Imaging Spectrum | Optical |
| Satellite | ResourceSat-2 and ResourceSat-2A only |
| Sensor Type | LISS4 only |
| Products | Level-2_GeoreferencedTerrain only |
| Themes | nothing |

**Satellite-Sensor:** under **OpenData_DirectDownload**, tick the ResourceSat-2 and 2A LISS4 entries. If MX70 and MX23 are both offered, choose MX70, which covers a wider strip. Use **OpenData_OnOrder** only if direct download gives nothing.

Then submit.

## Step 3: Choose the images

1. In **Search-Results**, type `102_64` in the **Filter Results** box. Scenes ending in 102_64 cover Chennai. Scenes ending in 103_64 are mostly sea.
2. Read the small previews like this:

   | In the preview | Meaning |
   |---|---|
   | Red | Plants. This is normal for these images |
   | Dark blue or black on the right | Sea |
   | Small white specks | Small clouds |
   | White or grey sheets | Heavy cloud, do not use |

3. One date can have two entries with the same scene number. They are the northern and southern halves, and Chennai needs both.

**What the searches found:**

| Date | Scene | Verdict |
|---|---|---|
| **15 Mar 2025, two entries** | **042910_102_64** | **Use both.** The southern half covers the city up to about 13.1 N and looks almost free of cloud. The northern half covers the rest, and its small clouds sit mostly north of the game area |
| 14 Feb 2026, two entries | 047684_102_64 | Fallback. The right area, but many small clouds |
| 2 May 2025, two entries | 043592_102_64 | No. A line of small clouds close to the city |
| 1 Jul 2025 | 073685_102_64 | No. Heavy cloud |
| 9 Jan 2026, two entries | 076413_102_64 | No. All cloud |
| 15 Mar 2026, two entries | 048096_103_64 | No. Mostly sea |
| 2 May 2026, two entries | 048778_103_64 | No. Mostly sea |

These verdicts come from the small previews. The full images will show whether any thin cloud was missed.

## Step 4: Download

1. Press the **cart icon** beside each of the two 15-Mar-2025 results. Do not press **Add these products to Cart**, which looks like it adds every result.
2. Open the **Cart** tab, check that it holds two items dated 15-Mar-2025, and confirm.
3. Download them. Images older than three months may be prepared first, and ISRO then sends an email. Check the spam folder too.
4. Keep both files as zips. Each should hold the green, red and near-infrared bands (`BAND2.tif`, `BAND3.tif`, `BAND4.tif`) and a `BAND_META.txt`.

## Step 5: Hand them over

1. Open https://github.com/venkatarangan/flychennai/releases/new
2. Enter the tag `isro-source` and drag in both zips. Each file must be under 2 GB.
3. Tick **Set as a pre-release** and publish. While the repository is private, only people with access to it can see the files.
4. Say "ISRO image uploaded" in the chat.

Delete the release once the game images are made, and before the repository becomes public. Only the finished, reduced images stay in the game.

## Credit and terms

Checked against the Bhoonidhi end user licence agreement as supplied on 24 December 2026 (https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/TnC.html). This is a plain reading, not legal advice.

| The terms say | What we do |
|---|---|
| Data of 5 metres and coarser is free and open to registered users | Use LISS-IV (5.8 m) only. Nothing finer than 5 m |
| It may be published, reproduced, distributed and combined with other data, worldwide and royalty-free | Keep the finished game images in the repository, public or private |
| Credit must read ISRO-IRS | Show it in the game, the About page and the README |
| The original data must not be redistributed commercially or commercialised in its original form | Never sell it. Delete the original zips from GitHub once the game images are made |
| ISRO may change the terms, and gives no warranty | Keep this dated note |

Any open-source licence added to this repository covers the code only. The ISRO images stay under ISRO's terms, so say so beside the licence.
