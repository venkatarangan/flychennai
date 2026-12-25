# ISRO images in FlyChennai

| | |
|---|---|
| Satellite and sensor | Resourcesat-2A, LISS-IV MX70, Level-2 terrain corrected |
| Scenes | 042910_102_64, north and south halves |
| Taken | 15 March 2025 |
| Detail | 5.8 m, supplied at 5 m per pixel |
| Source | https://bhoonidhi.nrsc.gov.in, open data |
| In the game | `public/data/sat5`, used only by the satellite map |

LISS-IV has no blue band, so it supplies fine detail and Sentinel-2 supplies colour. The two were matched to about 3 m.

The original scenes are not kept in this repository. They can be downloaded again from Bhoonidhi.

## Terms

From the [Bhoonidhi terms](https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/TnC.html) and the [Indian Space Policy 2023](https://www.isro.gov.in/media_isro/pdf/IndianSpacePolicy2023.pdf), read in December 2026. Not legal advice.

| Term | Here |
|---|---|
| Data of 5 m and coarser is free and open to all; Bhoonidhi asks users to register | Only LISS-IV is used. Nothing finer |
| May be published, reproduced, distributed and combined with other data | The processed squares are published with the game |
| Credit: ISRO-IRS | Shown with the satellite map, in About and in the README |
| Not to be sold in its original form | The originals are neither sold nor passed on |

Bhuvan, ISRO's other site, has different terms. Do not use its images.

## Replacing the images

1. Register at Bhoonidhi and open Browse & Order.
2. Search with these values. Set the dates before the filters.

   | Field | Value |
   |---|---|
   | Polygon, TL_Lat / TL_Lon | 13.20 / 80.13 |
   | Polygon, BR_Lat / BR_Lon | 12.90 / 80.35 |
   | Dates | January to May, the clearest months |
   | Open/Priced | Open_Data |
   | Resolution | 5m - 25m (Medium) |
   | Satellite, sensor | ResourceSat-2 and 2A, LISS4 (MX70 if offered) |
   | Product | Level-2_GeoreferencedTerrain |

3. Take scenes ending in `102_64`. Those ending in `103_64` are mostly sea. Two entries for one date are the north and south halves, and both are needed. In the previews, red is vegetation and white sheets are cloud.
4. Add only those two to the cart, and download the zips to a folder outside the project.
5. Run `build_liss4.py` as described in `tools/data/README.md`.
