from pathlib import Path
from html.parser import HTMLParser
import base64
import json
import re
import subprocess
import sys

root = Path(__file__).resolve().parents[1]
source = root / 'dyar-profile-live.html'
text = source.read_text(encoding='utf-8')
if '__DYAR_PORTRAIT_DATA__' in text:
    image = 'data:image/webp;base64,' + base64.b64encode((root / 'portrait.webp').read_bytes()).decode('ascii')
    text = text.replace('__DYAR_PORTRAIT_DATA__', image)
    source.write_text(text, encoding='utf-8')
scripts = '\n'.join(re.findall(r'<script>([\s\S]*?)</script>', text))
script_file = root / 'qa' / 'profile-script.js'
script_file.write_text(scripts, encoding='utf-8')
subprocess.run(['node', '--check', str(script_file)], check=True)
renderer = Path('C:/Users/Lallo/.codex/plugins/cache/openai-bundled/visualize/1.0.55/skills/visualize/scripts/render.py')
preview = root / 'qa' / 'profile-preview.html'
subprocess.run([sys.executable, str(renderer), str(source), str(preview), '--force'], check=True)

class FrameParser(HTMLParser):
    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'iframe' and 'data-srcdoc' in values:
            (root / 'qa' / 'profile-direct.html').write_text(values['data-srcdoc'].replace('__CODEX_VISUALIZATION_WIDGET_STATE__', '{}'), encoding='utf-8')

FrameParser().feed(preview.read_text(encoding='utf-8'))
print(json.dumps({'fragmentBytes': source.stat().st_size, 'scriptSyntax': 'passed', 'preview': str(preview)}, ensure_ascii=True))
