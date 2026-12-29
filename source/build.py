from pathlib import Path
p = Path(__file__).parent
# The distributable file is index.html, one folder up next to this source folder; tests read the same path.
out = p.parent / 'index.html'
read = lambda name: (p / name).read_text(encoding='utf-8')
# The app script is these files joined in this order. theme.js is separate: it runs in <head>, before anything is drawn.
scripts = ['model.js', 'insights.js', 'parts.js', 'charts.js', 'search.js', 'filters.js', 'notices.js', 'whatif.js', 'simulator.js', 'ui.js']
html = '''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Financial Regret Simulator · Personal Finance</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; connect-src 'none'">
<style>'''+read('style.css')+'''</style><script data-part="theme">'''+read('theme.js')+'''</script></head><body>'''+read('body.html')+'<script>'+'\n'.join(map(read, scripts))+'</script></body></html>'
out.write_text(html, encoding='utf-8', newline='\n')
print('Built', out)
