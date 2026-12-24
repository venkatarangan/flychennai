# Getting the free ISRO images

FlyChennai can use ISRO's LISS-IV satellite images. They show 5.8 metres per pixel, against 10 metres in version 1. They are free, but ISRO asks each person to register, so you have to do this part.

## 1. Register

1. Open https://bhoonidhi.nrsc.gov.in and choose **Bhoonidhi Browse & Order**.
2. Choose **Login**, then **Sign Up**, and fill in the form.
3. Keep your password to yourself. It is not needed for the game.

## 2. Find an image

Fill in the **Search-Criteria** page from top to bottom. Set the dates before the filters, because the filters grey out what is not available for the dates chosen.

1. **Area of Interest:** choose the **Polygon** tab.

   | Box | Enter |
   |---|---|
   | TL_Lat | 13.20 |
   | TL_Lon | 80.13 |
   | BR_Lat | 12.90 |
   | BR_Lon | 80.35 |

   Press the blue pin button and check that the box on the map sits over Chennai.
2. **Date range:** 1 January 2026 to 31 May 2026. These are the clear months. October to December is mostly cloud.
3. **Filters:**

   | Filter | Tick |
   |---|---|
   | Open/Priced | Open_Data |
   | Resolution | 5m - 25m (Medium) |
   | Imaging Spectrum | Optical |
   | Satellite | ResourceSat-2 and ResourceSat-2A only |
   | Sensor Type | LISS4 only |
   | Products | Level-2_GeoreferencedTerrain only |
   | Themes | nothing |

4. **Satellite-Sensor:** open **OpenData_DirectDownload** and tick the ResourceSat-2 and 2A LISS4 entries. Choose MX70 if there is a choice, because it covers a wider strip than MX23. If nothing is found, use **OpenData_OnOrder** instead.
5. Submit, open **Search-Results** and look at the small previews. Pick one with **no cloud over the city**. If no single image covers the box, pick two from the same day that cover it together.
   Chennai is in scenes whose number ends in **102_64**. Scenes ending in 103_64 are mostly sea and hold only a strip of the coast. Previews show plants in red, which is normal. White specks are small clouds.
6. If every image is cloudy or there are none, try January to May 2025, then 2024.

## 3. Download

1. Add it to the cart, confirm the cart and download.
2. Images older than three months are prepared on request. ISRO sends an email when they are ready, so check the spam folder too.
3. You will get a zip file holding `BAND2.tif`, `BAND3.tif`, `BAND4.tif` and `BAND_META.txt`. Leave it zipped.

## 4. Hand it over

1. Open https://github.com/venkatarangan/flychennai/releases/new
2. Type the tag `isro-source`, and drag the zip into the box for attaching files. Each file must be under 2 GB.
3. Tick **Set as a pre-release** and publish. While the repository is private, only people with access to it can see the file.
4. Say "ISRO image uploaded" in the chat.

The zip can be deleted from GitHub once the game images are made. Only the finished, reduced images are kept in the game.

## Credit and terms

Checked against the Bhoonidhi end user licence agreement as supplied on 24 December 2026 (https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/TnC.html). This is a plain reading, not legal advice.

| The terms say | What we do |
|---|---|
| Data of 5 metres and coarser is free and open to registered users | Use LISS-IV (5.8 m) only. Nothing finer than 5 m |
| It may be published, reproduced, distributed and combined with other data, worldwide and royalty-free | Keep the finished game images in the repository, public or private |
| Credit must read ISRO-IRS | Show it in the game, the About page and the README |
| The original data must not be redistributed commercially or commercialised in its original form | Never sell it. Delete the original zip from GitHub once the game images are made |
| ISRO may change the terms, and gives no warranty | Keep this dated note |

- Download from **Bhoonidhi**, not from Bhuvan. Bhuvan is another ISRO site and its terms do not allow redistribution.
- Any open-source licence added to this repository covers the code only. The ISRO images stay under ISRO's terms, so say so beside the licence.

LISS-IV records green, red and near-infrared, but not blue. The game takes its fine detail from LISS-IV and its natural colour from Sentinel-2.

## Search notes

January to May 2026 gave eight results. 9 January is all cloud. 15 March and 2 May (103_64) are mostly sea. 14 February (102_64, two scenes) covers the city but has scattered small clouds, so it is the fallback if no clearer image turns up in earlier years.

**Chosen: 15 March 2025, scene 042910_102_64, both entries.** The southern one covers the city up to about 13.1 N and looks almost free of cloud. The northern one covers the rest. Its small clouds sit mostly north of the game area.
