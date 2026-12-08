import json, subprocess
from library.render_assets import build_render_assets
from library.build import write_library
from rules.build_runtime import write_runtime
library = write_library()
runtime = write_runtime()
subprocess.run(['node', 'rules/build-pilot.js'], check=True)
native = '\n'.join(open(f).read() for f in ['pilot-runtime.js','host-choice.js','choice-ui.js','hand-order.js','presentation-effects.js','card-assets.js','replay-ui.js','replay-meta.js','replay-numbers.js','online-loader.js','replay-import.js'])
subprocess.run(['node', 'tools/build-deck-recognition-data.cjs'], check=True)
recognition_data = json.load(open('deck-recognition-data.json'))
ui = open('ui.html').read(); decktools = open('deck-tools.js').read() + '\nwindow.BREAK_RECOGNITION_DATA=' + json.dumps(recognition_data, ensure_ascii=False).replace('<','\\u003c') + ';\n' + open('deck-recognition.js').read() + '\n' + open('my-decks.js').read() + '\n' + open('deck-sync.js').read() + '\n' + open('deck-sharing.js').read() + '\n' + open('match-records.js').read()
# Legacy engine stays a Node regression oracle; only static presentation data
# are imported at build time. The public page contains no old Game or bridge.
table_data = subprocess.check_output(['node','-e',"const E=require('./engine');process.stdout.write(JSON.stringify({DEF:E.DEF,DECKS:E.DECKS}))"], text=True)
open('online-decks.json','w').write(json.dumps(json.loads(table_data)['DECKS'], ensure_ascii=False))
eng = 'window.BreakTableData=' + table_data.replace('<','\\u003c') + ';\n' + open('table-data.js').read()
assets = build_render_assets()
imgs = {code: a['full'] for code, a in assets.items()}
thumbs = {code: a['thumb'] for code, a in assets.items()}
support = json.load(open('card-support.json'))
assert all('</script' not in script for script in [eng, decktools, native])
out = ui.replace('/*NATIVE*/', native).replace('/*ENGINE*/', eng).replace('/*DECKTOOLS*/', decktools).replace('/*SUPPORT*/', 'window.BREAK_SUPPORT = ' + json.dumps(support).replace('<', '\\u003c') + ';').replace('/*IMAGES*/', 'window.CARD_IMG = ' + json.dumps(imgs) + ';window.CARD_THUMB = ' + json.dumps(thumbs) + ';')
open('index.html', 'w').write(out)
print('images', len(imgs), 'size', len(out))
