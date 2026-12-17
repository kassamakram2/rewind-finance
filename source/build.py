from pathlib import Path
p = Path(__file__).parent
# The distributable file lives one folder up, next to this source folder; tests read the same path.
out = p.parent / 'Financial-Regret-Simulator-v2-Open-Me.html'
read = lambda name: (p / name).read_text(encoding='utf-8')
html = '''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Financial Regret Simulator · Personal Finance</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<style>'''+read('style.css')+'''</style></head><body>'''+read('body.html')+'<script>'+read('model.js')+'\n'+read('ui.js')+'</script></body></html>'
out.write_text(html, encoding='utf-8', newline='\n')
print('Built', out)
