#!/bin/sh
# Daylight brand photography for KurdLove (run from the repository root).
S="Editorial documentary photograph, natural daylight, adult Kurdish people with real skin texture, warm neutral color grading, greens and deep pomegranate red accents, no purple, no text, no logos, no flags, no hearts graphics."
g() { rork ai image "$S $3" --aspect-ratio "$2" -o "assets/generated/brand/$1.png" & }
g bg-edge 9:16 "A quiet green mountain valley path in spring morning light, lots of calm sky at top."
g hero 9:16 "A couple in their late twenties walking a mountain path above a stone village, spring greenery."
g dance 4:3 "A joyful line dance at an outdoor Kurdish celebration in a park, colorful traditional dress."
g landscape 2:3 "Wide layered green mountains of Kurdistan with a winding river, late morning, no people."
g match 4:3 "A couple in their late twenties sitting on a hillside seen from behind, green mountains."
g premium 4:3 "A smiling woman around 30 looking at her phone at a sunny cafe table with a glass of tea."
g search 4:3 "Two friends in their twenties meeting and greeting on a sunny city street."
g services 4:3 "A consultant and a client talking over a tablet in a bright studio."
g market 4:3 "Craftspeople at a bright market stall with embroidered textiles, pottery and fresh food."
g music 4:3 "Friends playing daf and tembur on a sunny terrace with tea, mountains behind."
g food 4:3 "A couple sharing a generous Kurdish meal outdoors at a wooden table."
g gathering 4:3 "Guests chatting and dancing at an outdoor garden wedding party in golden afternoon light."
g portrait 4:5 "A happy couple in traditional Kurdish dress standing on a green hill, mountains behind."
wait
