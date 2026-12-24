#!/usr/bin/env python3
"""Neighbourhood and locality names -> areas.json."""
import json, re, math
import shapely, pyarrow.parquet as pq
from common import *

# Standard Tamil spellings for well-known places (fills gaps and corrects the source).
TA = """Mylapore=மயிலாப்பூர்|T. Nagar=தியாகராய நகர்|Adyar=அடையாறு|Triplicane=திருவல்லிக்கேணி|Egmore=எழும்பூர்|
Nungambakkam=நுங்கம்பாக்கம்|Royapettah=ராயப்பேட்டை|Anna Nagar=அண்ணா நகர்|Velachery=வேளச்சேரி|Guindy=கிண்டி|
Besant Nagar=பெசன்ட் நகர்|Thiruvanmiyur=திருவான்மியூர்|George Town=ஜார்ஜ் டவுன்|Royapuram=ராயபுரம்|Perambur=பெரம்பூர்|
Kilpauk=கீழ்ப்பாக்கம்|Chetpet=சேத்துப்பட்டு|Saidapet=சைதாப்பேட்டை|Kodambakkam=கோடம்பாக்கம்|Vadapalani=வடபழனி|
Ashok Nagar=அசோக் நகர்|K.K. Nagar=கே.கே. நகர்|Porur=போரூர்|Ambattur=அம்பத்தூர்|Koyambedu=கோயம்பேடு|
Tondiarpet=தண்டையார்பேட்டை|Alandur=ஆலந்தூர்|Pallavaram=பல்லாவரம்|Mandaveli=மந்தைவெளி|Raja Annamalai Puram=ராஜா அண்ணாமலைபுரம்|
Alwarpet=ஆழ்வார்பேட்டை|Teynampet=தேனாம்பேட்டை|Kotturpuram=கோட்டூர்புரம்|Taramani=தரமணி|Perungudi=பெருங்குடி|
Chepauk=சேப்பாக்கம்|Santhome=சாந்தோம்|West Mambalam=மேற்கு மாம்பலம்|Purasawalkam=புரசைவாக்கம்|Washermanpet=வண்ணாரப்பேட்டை|
Korukkupet=கொருக்குப்பேட்டை|Choolai=சூளை|Island Grounds=தீவுத்திடல்|Athipet=அத்திப்பட்டு|
Sri Ragavendra Nagar=ஸ்ரீ ராகவேந்திரா நகர்|Mattankuppam=மாட்டாங்குப்பம்|St. Thomas Mount Cantonment=பரங்கிமலை கண்டோன்மென்ட்|
Aminjikarai=அமைந்தகரை|Chintadripet=சிந்தாதிரிப்பேட்டை|MRC Nagar=எம்.ஆர்.சி. நகர்|Ramapuram=ராமாபுரம்|Alapakkam=ஆலப்பாக்கம்|
Keelkattalai=கீழ்க்கட்டளை|Park Town=பூங்கா நகர்|Thoraipakkam=துரைப்பாக்கம்|Alwarthirunagar=ஆழ்வார்திருநகர்|
Periamet=பெரியமேடு|Broadway=பிராட்வே|Meenambakkam=மீனம்பாக்கம்|Nanganallur=நங்கநல்லூர்|Sowcarpet=சௌகார்பேட்டை|
CIT Nagar=சி.ஐ.டி. நகர்|Thiru Vi Ka Nagar=திரு.வி.க. நகர்|Sembium=செம்பியம்|Pudupet=புதுப்பேட்டை|Zam Bazaar=ஜாம் பஜார்|
Ayanavaram=அயனாவரம்|Villivakkam=வில்லிவாக்கம்|Vepery=வேப்பேரி|Choolaimedu=சூளைமேடு|Arumbakkam=அரும்பாக்கம்|
Saligramam=சாலிகிராமம்|Virugambakkam=விருகம்பாக்கம்|Valasaravakkam=வளசரவாக்கம்"""
TA = dict(s.strip().split("=") for s in TA.split("|") if s.strip())
RENAME = {"Thiyagaraya Nagar": "T. Nagar", "K.K.Nagar": "K.K. Nagar", "Gandhinagar": "Gandhi Nagar", "Thuraipakkam": "Thoraipakkam"}
MAJOR = set("""Mylapore,T. Nagar,Adyar,Triplicane,Egmore,Nungambakkam,Royapettah,Anna Nagar,Velachery,Guindy,Besant Nagar,
Thiruvanmiyur,George Town,Royapuram,Perambur,Kilpauk,Saidapet,Kodambakkam,Vadapalani,K.K. Nagar,Porur,Ambattur,Koyambedu,
Tondiarpet,Alandur,Meenambakkam,Madhavaram,Thiruvottiyur""".replace("\n", "").split(","))
SKIP = re.compile(r"^(Ward ?\d+|Zone \d+.*|Sector \d+|[A-Z]{1,2} Block|Chennai|Chennai District|Chennai Metropolitan Area)$|Cantonment Board|Quarters")

def main():
    a = parser(__doc__).parse_args()
    t = pq.read_table(os.path.join(a.data, "division.parquet"), columns=["geometry", "subtype", "names"])
    out = []
    for g, sub, names in zip(shapely.from_wkb(t["geometry"].to_numpy(zero_copy_only=False)),
                             t["subtype"].to_pylist(), t["names"].to_pylist()):
        p = g if g.geom_type == "Point" else g.representative_point()
        x, z = to_xz([[p.x, p.y]])[0]
        if math.hypot(x, z) > 15500 or sub == "county" or not names:
            continue
        common = dict(names.get("common") or [])
        en = names.get("primary") or ""
        ta = common.get("ta", "")
        if re.search("[\u0b80-\u0bff]", en):
            ta, en = ta or en, common.get("en", "")
        en = en.strip()
        if not en or SKIP.search(en):
            continue
        en = RENAME.get(en, en)
        ta = TA.get(en, ta)
        if not re.search("[\u0b80-\u0bff]", ta):
            ta = ""
        rank = 0 if en in MAJOR else (1 if sub in ("macrohood", "locality") else 2)
        out.append(dict(en=en, ta=ta, x=int(round(x)), z=int(round(z)), rank=rank))
    out.sort(key=lambda r: (r["rank"], r["en"], -bool(r["ta"])))
    kept = []
    norm = lambda s: re.sub(r"[^a-z]", "", s.lower())
    for r in out:
        if any(norm(k["en"]) == norm(r["en"]) and math.hypot(k["x"] - r["x"], k["z"] - r["z"]) < 2500 for k in kept):
            continue
        kept.append(r)
    # The beach has no area of its own in the source, and every first flight starts there.
    kept[:0] = [dict(en="Marina Beach", ta="மெரினா கடற்கரை", x=x, z=z, rank=0) for x, z in ((150, 450), (250, -350), (420, -1150))]
    atomic_write(os.path.join(a.out, "areas.json"), json.dumps(kept, ensure_ascii=False, separators=(",", ":")).encode())
    print("areas.json", len(kept), "with Tamil", sum(bool(r["ta"]) for r in kept),
          "ranks", [sum(r["rank"] == i for r in kept) for i in range(3)],
          "missing major", sorted(MAJOR - {r["en"] for r in kept}))

if __name__ == "__main__":
    main()
