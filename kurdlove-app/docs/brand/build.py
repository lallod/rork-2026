#!/usr/bin/env python3
"""Builds the KurdLove audit + brand kit (HTML, PDF, PNG boards). Run from kurdlove-app/."""
import base64, io, re, subprocess, pathlib, html
from PIL import Image
OUT = pathlib.Path("docs/brand")

def theme(name):
    src = pathlib.Path("constants/colors.ts").read_text()
    block = src.split(f"export const {name}: ThemeColors = {{")[1].split("};")[0]
    return dict(re.findall(r"(\w+): '(#[0-9A-Fa-f]{6})'", block))
L, D = theme("KurdLoveLight"), theme("MidnightRose")
SUN = "#F2C84B"

def rgb(h): return tuple(int(h[i:i+2], 16) for i in (1, 3, 5))
def lum(h):
    c = [(v/255)/12.92 if v/255 <= .04045 else (((v/255)+.055)/1.055)**2.4 for v in rgb(h)]
    return .2126*c[0] + .7152*c[1] + .0722*c[2]
def cr(a, b):
    x, y = sorted([lum(a), lum(b)], reverse=True); return (x+.05)/(y+.05)
def cmyk(h):
    r, g, b = (v/255 for v in rgb(h)); k = 1-max(r, g, b)
    return "0 0 0 100" if k == 1 else " ".join(str(round(100*(1-v-k)/(1-k))) for v in (r, g, b)) + f" {round(100*k)}"
def img(path, w=700):
    im = Image.open(path).convert("RGB"); im.thumbnail((w, w*2)); b = io.BytesIO(); im.save(b, "JPEG", quality=80)
    return "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()
def svg(name): return (OUT/name).read_text()
def icon(name):
    src = pathlib.Path(f"node_modules/lucide-react-native/dist/esm/icons/{name}.js").read_text()
    body = ""
    for tag, attrs in re.findall(r'\[\s*"(\w+)",\s*\{(.*?)\}\s*\]', src, re.S):
        a = " ".join(f'{k}="{v}"' for k, v in re.findall(r'(\w+):\s*"([^"]*)"', attrs) if k != "key")
        body += f"<{tag} {a}/>"
    return f'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{body}</svg>'

font = base64.b64encode(pathlib.Path("assets/fonts/NotoSansArabic-Regular.ttf").read_bytes()).decode()
pages = []
def page(title, body, cls=""):
    pages.append(f'<section class="page {cls}"><header><span>KurdLove</span><h2>{title}</h2><b>{len(pages)+1:02d}</b></header>{body}</section>')
def ul(items): return "<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>"
def cards(items, n=3): return f'<div class="grid g{n}">' + "".join(f'<div class="card"><h3>{t}</h3>{b}</div>' for t, b in items) + "</div>"
def table(head, rows): return "<table><tr>" + "".join(f"<th>{h}</th>" for h in head) + "</tr>" + "".join("<tr>" + "".join(f"<td>{c}</td>" for c in r) + "</tr>" for r in rows) + "</table>"

page("", f'<div class="cover"><div><div class="logo">{svg("app-icon.svg")}</div><h1>KurdLove</h1><p>Brand, visual and UI/UX audit with brand kit<br>December 2026</p><p class="tag">Close to home, wherever you are.</p></div><img src="{img("assets/images/welcome-user-love-mountain.jpg")}"></div>', "coverpage")

scores = [("Brand identity",4,"Three looks: pomegranate start page, green app, purple sunset art"),("Color",5,"Real light/dark themes, but about 80 hex values and many bypasses"),("Typography",4,"Over 20 sizes; weight 900 was the most used weight (245 times)"),("Layout and buttons",6,"Touch areas mostly fine; about 40 different corner radii"),("Icons",7,"Almost all Lucide; sizes and strokes vary"),("Wording",6,"Calm and clear; Retry and Try again mixed"),("Imagery",3,"Natural portraits beside purple fantasy art")]
page("Scores before the redesign and top five changes", '<div class="grid g2"><div>' + table(["Area","Score","Why"], [(a, f"<b>{s}/10</b>", w) for a, s, w in scores]) + '</div><div class="card"><h3>Top five</h3><ol><li>Make button text readable in dark mode (white on #66B486 was 2.5:1).</li><li>Replace the stock sun icon with an own symbol.</li><li>Replace purple artwork with daylight photography.</li><li>One type scale, 12 pt minimum.</li><li>One set of radii, buttons, cards and fields.</li></ol><p class="note">Scores come from code, styles and images, not from user testing.</p></div></div>')

page("Findings: entry screens", table(["Screen and file","Finding","Fix"], [
 ("Start: app/welcome.tsx, components/welcome/welcomeTheme.ts","Own palette (#C92F45, #FAF8F5) unrelated to the app","Palette now reads constants/colors.ts and brand.ts"),
 ("Sign-in: app/auth.tsx","Flag badge over the hero; purple sunset scenes","Badge removed; daylight photos"),
 ("Onboarding: app/onboarding-profile.tsx","Purple map artwork; hero title 30/33 is tight for Sorani","Landscape photo; one 28 pt title size"),
 ("Brand badge: components/AppBrandBadge.tsx","Stock Sun icon plus 20 x 4 pt flag stripe, unreadable at that size","BrandMark sun-heart, no stripe"),
 ("Service setup: app/create-service-profile.tsx","Crown-and-hearts 3D art reads as a different product","Daylight photos of real situations"),
 ("Onboarding: LaunchQaGuide","Testing checklist in the screen file; shown only when launch QA mode is on","Keep it off in release builds"),
]))
page("Findings: core screens", table(["Screen and file","Finding","Fix"], [
 ("Dating: app/(tabs)/swipe/index.tsx","Like was green, the same color as every ordinary action","Like is pomegranate, text color follows theme"),
 ("Dating card: components/SwipeCard.tsx","11 pt badges over photos","12 pt minimum"),
 ("Navigation: components/AppBottomNav.tsx","9 pt unread number, white on light accent","12 pt, themed text color"),
 ("Profile editor: app/edit-profile.tsx","9 pt Primary label","12 pt, themed text color"),
 ("Event: app/event-detail.tsx","RSVP white on light green (2.5:1) and on the disabled border color","primaryButtonText; muted text when disabled"),
 ("Upgrade: app/modal.tsx","White text on light green in dark mode","primaryButtonText"),
 ("Safety: app/safety.tsx","Hero gradient runs green to red, muddy in the middle","Nice-to-have: solid green"),
 ("Events, chat, feed","The word Retry and Try again are used for the same action","Nice-to-have: use Try again everywhere"),
 ("Demo notices: app/settings-detail.tsx, app/report.tsx","Demo wording exists, guarded by non-live mode","Correct as it is; verify release is live mode"),
]))

def sw(n, h, use): return f'<div class="sw"><i style="background:{h}"></i><b>{n}</b><span>{h}<br>RGB {" ".join(map(str,rgb(h)))}</span><em>{use}</em></div>'
roles = [("background","Screen canvas"),("card","Cards, sheets"),("secondary","Soft fill"),("primary","Actions"),("accent","Love, likes"),("foreground","Text"),("textSecondary","Secondary text"),("mutedForeground","Captions"),("border","Hairlines"),("destructive","Delete, report"),("warning","Warnings"),("info","Information")]
for label, T in (("Light", L), ("Dark", D)):
    page(f"Color tokens: {label}", '<div class="swatches">' + "".join(sw(k, T[k], u) for k, u in roles) + sw("sun", SUN, "Symbol and small highlights only; never text on light") + "</div>")

rows = []
for n, fg, bg in [("Text","foreground","background"),("Secondary","textSecondary","background"),("Caption","mutedForeground","background"),("Link","primary","background"),("Love","accent","background"),("Warning","warning","secondary"),("Information","info","background"),("Online","onlineGreen","background"),("Primary button","primaryButtonText","primary"),("Love button","primaryButtonText","accent"),("Danger button","primaryButtonText","destructive")]:
    r = [n]
    for T in (L, D):
        v = cr(T[fg], T[bg]); r += [f'<span class="chip" style="color:{T[fg]};background:{T[bg]}">Aa</span> {v:.2f}:1', "AAA" if v >= 7 else "AA" if v >= 4.5 else "Large only" if v >= 3 else "Fail"]
    rows.append(r)
page("Contrast (WCAG 2.2), computed from the app tokens", table(["Pair","Light","Level","Dark","Level"], rows) + '<p class="note">AA needs 4.5:1 for normal text and 3:1 for large text and icons. Borders are decorative and never carry meaning alone. Likes and passes also differ by icon, not only color.</p>')

types = [("Large title",34,41,800,"Screen title"),("Title",22,28,700,"Section"),("Headline",17,22,700,"Card title, button"),("Body",16,24,400,"Reading text"),("Footnote",13,18,500,"Meta"),("Caption",12,16,500,"Smallest allowed")]
page("Typography", '<div class="grid g2"><div class="card"><h3>English, Kurmanji: system font</h3>' + "".join(f'<p style="font-size:{s}px;line-height:{l}px;font-weight:{w}">{n} <small>{s}/{l} · {w} · {u}</small></p>' for n,s,l,w,u in types) + '</div><div class="card" dir="rtl"><h3>Sorani: Noto Sans Arabic (SIL OFL)</h3>' + "".join(f'<p class="ku" style="font-size:{s}px">بەخێربێیت بۆ کوردلۆڤ <small dir="ltr">{n}</small></p>' for n,s,*_ in types) + '<p class="note" dir="ltr">Never fix the line height for Sorani. No letter spacing. Sample text needs native review.</p></div></div>')

page("Spacing, corners, depth and surfaces", cards([("Spacing", "".join(f'<div class="bar"><i style="width:{v*3}px"></i>{n} {v}</div>' for n,v in [("xs",4),("sm",8),("md",12),("lg",16),("xl",24),("xxl",32)])),("Corners", "".join(f'<div class="rad" style="border-radius:{min(v,28)}px">{n} {v}</div>' for n,v in [("chip",8),("control",12),("field",16),("card",20),("sheet",24),("pill",999)])),("Depth and surfaces", ul(["One soft shadow for floating things: y 3, blur 10, 12%","Cards use a 1 pt hairline, no shadow","Blur only behind navigation over moving content","Gradients only as dark fades that keep text on photos readable","Page padding 16; respect safe areas; 44 x 44 minimum touch"]))]))

states = [("Default",""),("Pressed","opacity:.8;transform:scale(.97)"),("Disabled",f"background:{L['border']};color:{L['mutedForeground']};border-color:{L['border']}"),("Loading","opacity:.7")]
kinds = [("Primary",f"background:{L['primary']};color:#fff","Continue"),("Love",f"background:{L['accent']};color:#fff","Like"),("Secondary",f"background:#fff;color:{L['primary']};border-color:{L['border']}","Edit profile"),("Quiet",f"color:{L['primary']}","Keep looking"),("Danger",f"background:{L['destructive']};color:#fff","Delete account")]
page("Buttons: all variants and states", table(["Variant"]+[s for s,_ in states], [[k]+[f'<span class="btn" style="{st};{x}">{"Saving…" if s=="Loading" else t}</span>' for s,x in states] for k,st,t in kinds]) + '<p class="note">Height 48–52, pill shape, label 16–17 bold. Focus on web: 2 pt ring in primary. Icon-only buttons are at least 44 x 44 with an accessibility label. One primary button per screen.</p>')

page("Fields, cards, chips and messages", cards([("Fields", '<div class="field">First name</div><div class="field focus">Rojîn|</div><div class="field error">Email</div><p style="color:%s">Enter a valid email address.</p>' % L["destructive"]),("Card and chips", f'<img class="ph" src="{img("assets/images/welcome-bento-events.jpg",500)}"><h3>Newroz picnic in Oslo</h3><p>Sat 20 March, 13:00</p><span class="pill on">Events</span><span class="pill">Oslo</span>'),("Feedback", ul(["Success: say what happened. “Profile saved.”","Error: what failed and what to do. “Could not send. Try again.”","Empty: invite one action. “No posts yet. Create your first post.”","Loading: keep the layout; use skeletons"]))]))

names = ["heart","x","star","message-circle","bell","user","house","calendar","map-pin","briefcase-business","search","sliders-horizontal","camera","image-plus","shield-check","flag","lock","settings","check","plus","chevron-left","ellipsis","ticket","globe"]
page("Icons: Lucide, one grid, one stroke", '<div class="icons">' + "".join(f'<div>{icon(n)}<span>{n}</span></div>' for n in names if pathlib.Path(f"node_modules/lucide-react-native/dist/esm/icons/{n}.js").exists()) + '</div><p class="note">24 pt grid, 2 pt stroke, sizes 16 / 20 / 24 / 32. Apple and Google marks are the providers’ official logos and are the only exceptions.</p>')

page("Logo system", f'<div class="grid g4"><div class="logo-box" style="background:{L["primary"]}">{svg("app-icon.svg")}<p>App icon</p></div><div class="logo-box">{svg("logo-mark.svg")}<p>Symbol</p></div><div class="logo-box">{svg("logo-mark-mono.svg")}<p>One color</p></div><div class="logo-box"><div class="lock">{svg("logo-mark.svg")}<strong>KurdLove</strong></div><p>Lockup</p></div></div>' + cards([("Meaning", "<p>Nine hand-drawn rays around a heart: light, warmth and home. It is deliberately unlike the 21-ray flag sun.</p>"),("Space and size", ul(["Clear space: the heart’s width on all sides","Minimum 24 px on screen, 10 mm in print","Under 24 px use the app icon tile"])),("Before launch", "<p>Run a trademark and app-store name search. No legal clearance has been done.</p>")]))

page("Do and don’t", cards([("Do", ul(["Green for actions, pomegranate for love","Saffron in small amounts","Daylight photos of real moments","Sun-heart with clear space","One headline, one action","Ask consent for every person shown"])),("Don’t", ul(["Flags, party symbols or maps with borders","Purple gradients, glow, floating hearts, crowns","Stretch, rotate or outline the symbol","White text on light green or saffron","Stereotypes or only one region, age or dress","Fake members, reviews or numbers"])),("Image direction", f'<img class="ph" src="{img("assets/images/welcome-user-community-music.jpg",500)}"><p>Natural light, real texture, mixed ages, modern and traditional dress. Current photos are AI-made placeholders: use licensed photos with model releases for public marketing, and never present them as members.</p>')]))

page("Voice and microcopy", '<p class="big">Warm, plain, respectful. We speak like a good neighbour, never like a pick-up line.</p>' + table(["Moment","Say","Avoid"], [("Start","Close to home, wherever you are.","Find your soulmate tonight!"),("Sign-up","Meet Kurds near you and around the world.","Join millions of singles"),("Match","You and Rojîn liked each other. Say hello.","BOOM! It’s a match!!!"),("Error","Could not send. Check your connection and try again.","Something went wrong (500)"),("Delete","This permanently deletes your account.","Are you sure? We’ll miss you"),("Safety","Meet in public. Tell a friend.","Stay safe out there!")]) + "<p>Sentence case. Verbs on buttons. No exclamation marks in errors. Kurmanji and Sorani copy is written by native speakers, not machine translation.</p>")

def phone(blocks): return '<div class="phone">' + "".join(f'<div style="flex:{f}" class="{c}">{t}</div>' for t,f,c in blocks) + "</div>"
page("Layout wireframes", '<div class="grid g4">' + "".join(f"<div>{phone(b)}<p>{n}</p></div>" for n,b in [("Dating",[("Brand · filters",1,""),("Photo, name, facts",8,"hi"),("Pass · Star · Like",2,""),("Tabs",1,"")]),("Feed",[("Brand · create",1,""),("Stories",2,""),("Event card",5,"hi"),("Post",3,""),("Tabs",1,"")]),("Sign-up",[("Symbol, headline",3,""),("Fields",4,""),("Primary",1,"hi"),("Apple · Google",2,"")]),("Detail",[("Photo, back",4,"hi"),("Title, facts",2,""),("Text",4,""),("Fixed action",1,"hi")])]) + "</div>")

page("App icon, splash and onboarding", f'<div class="grid g4"><div class="logo-box">{svg("app-icon.svg")}<p>Icon 1024, no transparency, no text</p></div><div>{phone([("<div class=splash>"+svg("app-icon.svg")+"</div>",1,"")])}<p>Splash: canvas and tile only</p></div><div class="card" style="grid-column:span 2"><h3>Onboarding: three promises, then setup</h3><ol><li><b>Meet with respect.</b> Profiles, language and region.</li><li><b>Show up together.</b> Events near you.</li><li><b>Find trusted help.</b> Services from the community.</li></ol><p>One photo, one sentence, one button per step. Progress is visible; optional steps can be skipped. Permissions are asked when first needed.</p></div></div>')

shots = [("Close to home","welcome-user-love-mountain.jpg"),("Meet with respect","welcome-bento-dating.jpg"),("Share your day","welcome-user-community-music.jpg"),("Show up together","welcome-bento-events.jpg"),("Find trusted help","welcome-services-function.jpg"),("Safety built in","welcome-user-food-love.jpg")]
page("Store screenshots: six-slide story", '<div class="grid g6">' + "".join(f'<div class="shot"><h3>{t}</h3><img src="{img("assets/images/"+f,400)}"></div>' for t,f in shots) + '</div><p class="note">1320 x 2868 px (6.9 inch). These are layout mockups: final slides must show real screens of the finished app under each headline.</p>')

camps = [("Launch: Close to home","welcome-user-love-mountain.jpg","Kurds 18+ in Europe and at home","Close to home, wherever you are.","Join KurdLove"),("Newroz: Dance with us","welcome-kurdish-dance-concert-function.jpg","Event goers, February–March","Find your Newroz.","See events"),("Diaspora: Speak your heart","welcome-user-food-love.jpg","Second generation abroad","Someone who gets both of your homes.","Create profile")]
page("Ads: three campaign concepts", '<div class="grid g3">' + "".join(f'<div class="ad"><img src="{img("assets/images/"+f)}"><div>{svg("logo-mark.svg")}<h3>{h}</h3><span class="btn">{c}</span></div></div><p><b>{n}</b><br>{a}</p>'.join(["<div>","</div>"]) for n,f,a,h,c in camps) + '</div><p class="note">Sizes 1080x1080, 1080x1350, 1080x1920. Dating ads: 18+ targeting, no targeting by ethnicity or religion where the platform forbids it; check each platform’s dating-ad approval first.</p>')

page("Print and merchandise", cards([("Color start values (CMYK)", table(["Token","Hex","C M Y K"], [(n,h,cmyk(h)) for n,h in [("Green",L["primary"]),("Pomegranate",L["accent"]),("Saffron",SUN),("Ink",L["foreground"]),("Canvas",L["background"])]]) + "<p>Mathematical conversions; the printer must proof them.</p>"),("Formats", ul(["Flyer A5: photo two thirds, headline, QR","Poster A2: one headline readable at 3 m","Business card 85 x 55: symbol front, contact back","3 mm bleed, 5 mm safe margin, 300 dpi"])),("Merch and unboxing", ul(["Tote: one-color symbol, 20 cm","Stickers: round icon tile 50 mm","Tea glass: symbol in green","Welcome box: card, sticker, tea; a thank-you in the member’s language","Kilim diamond as the only extra ornament"]))]))

page("Social and creator kit", cards([("Formats and safe zones", ul(["Feed 1080x1350, 80 px margin","Story and reel 1080x1920: keep top 250 px and bottom 340 px clear","Cover: face and title in the centre square","Avatar: app icon tile"])),("Cover templates", ul(["Green with saffron symbol: announcements","Photo with bottom fade: stories of members (with consent)","Canvas with large quote: community voices"])),("Creators and co-branding", ul(["Lockup beside partner logo with a 1 pt divider and equal height","Label paid work #ad","Caption: one line, one action, link","#KurdLove #CloseToHome #Newroz","Never post screenshots with real profiles without consent"]))]))

page("Checklist", cards([("Quick wins (done in this round)", ul(["Readable button text in dark mode","Darker warning, gold, info and online colors","12 pt minimum, fewer weights","Aligned corner radii","New icon, splash and symbol","Flag badge and stripe removed"])),("High priority (next)", ul(["Look through every screen on a phone: light, dark, Sorani, large text","Shared Button, Card and Field components","Native Sorani review","Real app screenshots for the store","Licensed photography with releases"])),("Nice to have", ul(["One word for retry","Solid green safety header","Icon sizes reduced to 16/20/24/32","Motion guidelines","Trademark search"]))]))

css = """@page{size:A4 landscape;margin:0}@font-face{font-family:KU;src:url(data:font/ttf;base64,%s)}
*{box-sizing:border-box;margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{background:#ddd;color:%s;font:12px/1.45 -apple-system,'SF Pro Text',Inter,Arial,sans-serif}
.page{width:297mm;height:210mm;overflow:hidden;background:%s;margin:0 auto 8mm;padding:12mm 14mm;page-break-after:always}@media print{body{background:none}.page{margin:0}}
header{display:flex;gap:14px;align-items:baseline;border-bottom:1px solid %s;padding-bottom:8px;margin-bottom:14px}header span{color:%s;font-weight:800}header h2{flex:1;font-size:22px}
h3{font-size:14px;margin-bottom:8px}ul,ol{padding-left:16px}li{margin-bottom:4px}.grid{display:grid;gap:12px;margin-bottom:12px}.g2{grid-template-columns:1.6fr 1fr}.g3{grid-template-columns:repeat(3,1fr)}.g4{grid-template-columns:repeat(4,1fr)}.g6{grid-template-columns:repeat(6,1fr)}
.card,.logo-box{background:#fff;border:1px solid %s;border-radius:20px;padding:14px}table{width:100%%;border-collapse:collapse;background:#fff;margin-bottom:10px}th,td{text-align:left;padding:7px 9px;border-bottom:1px solid %s;vertical-align:middle}th{color:%s}
.note{color:%s;margin-top:8px}.big{font-size:20px;margin-bottom:12px}.cover{display:grid;grid-template-columns:1.2fr 1fr;gap:20px;height:100%%;align-items:center}.cover img{width:100%%;height:172mm;object-fit:cover;border-radius:24px}.cover h1{font-size:64px}.cover p{font-size:18px;margin-top:10px}.logo{width:110px;height:110px;border-radius:26px;overflow:hidden;margin-bottom:18px}.tag{color:%s;font-weight:700}.coverpage header{display:none}
.swatches{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}.sw{background:#fff;border-radius:16px;padding:8px;border:1px solid %s}.sw i{display:block;height:36mm;border-radius:10px;border:1px solid #0002;margin-bottom:6px}.sw b,.sw em,.sw span{display:block}.sw em{color:%s}
.chip{padding:2px 8px;border-radius:8px;font-weight:700}small{font-size:11px;font-weight:400;color:%s}.ku,[dir=rtl] h3{font-family:KU}.card p{margin-bottom:5px}
.bar i{display:inline-block;height:12px;background:%s;margin-right:8px;border-radius:3px}.rad{border:2px solid %s;padding:6px 12px;margin-bottom:5px}
.btn{display:inline-block;padding:11px 24px;border-radius:999px;border:1px solid transparent;font-weight:700;background:%s;color:#fff}
.field{border:1px solid %s;border-radius:16px;padding:12px;margin-bottom:8px}.focus{border:2px solid %s}.error{border-color:%s}.pill{display:inline-block;border:1px solid %s;border-radius:999px;padding:4px 10px;margin-right:6px}.on{background:%s;color:#fff}.ph{width:100%%;height:42mm;object-fit:cover;border-radius:12px;margin-bottom:8px}
.icons{display:grid;grid-template-columns:repeat(8,1fr);gap:10px}.icons div{background:#fff;border-radius:16px;padding:16px 4px;text-align:center}.icons svg{width:32px;height:32px}.icons span{display:block;font-size:10px}
.logo-box{text-align:center}.logo-box>svg{width:100%%;height:40mm}.lock{display:flex;align-items:center;justify-content:center;gap:6px;height:40mm;font-size:22px}.lock svg{width:46px;height:46px}
.phone{height:120mm;border:2px solid %s;border-radius:28px;padding:8px;display:flex;flex-direction:column;gap:6px;background:#fff;margin-bottom:6px}.phone>div{border-radius:10px;background:%s;display:flex;align-items:center;justify-content:center;text-align:center}.phone>.hi{background:%s;color:#fff}.splash svg{width:74px;height:74px;border-radius:18px}
.shot{background:%s;color:#fff;border-radius:18px;padding:10px;height:135mm;display:flex;flex-direction:column;justify-content:space-between}.shot h3{font-size:17px}.shot img{width:100%%;height:95mm;object-fit:cover;border-radius:14px}
.ad{position:relative;height:122mm;border-radius:20px;overflow:hidden;margin-bottom:8px}.ad img{width:100%%;height:100%%;object-fit:cover}.ad div{position:absolute;inset:auto 0 0;padding:40px 14px 14px;background:linear-gradient(transparent,#101713ee 45%%);color:#fff}.ad svg{width:36px;height:36px}.ad h3{font-size:19px;line-height:1.2}
""" % (font, L["foreground"], L["background"], L["border"], L["primary"], L["border"], L["border"], L["primary"], L["mutedForeground"], L["accent"], L["border"], L["mutedForeground"], L["mutedForeground"], L["primary"], L["primary"], L["primary"], L["border"], L["primary"], L["destructive"], L["border"], L["primary"], L["foreground"], L["secondary"], L["primary"], L["primary"])
doc = f'<!doctype html><html lang="en"><meta charset="utf-8"><title>KurdLove Brand Kit</title><style>{css}</style><body>{"".join(pages)}</body></html>'
(OUT/"KurdLove-Brand-Kit.html").write_text(doc)
subprocess.run(["node", str(OUT/"export.mjs")], check=True)
