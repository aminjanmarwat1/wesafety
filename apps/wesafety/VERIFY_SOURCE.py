from pathlib import Path
import hashlib, json, sys
root = Path(__file__).resolve().parent
inventory = json.loads((root/'SOURCE_INVENTORY.json').read_text(encoding='utf-8'))
errors = []
for row in inventory:
    p = root/'source'/row['path']
    if not p.is_file():
        errors.append('MISSING: '+row['path'])
    elif hashlib.sha256(p.read_bytes()).hexdigest() != row['sha256']:
        errors.append('CHANGED: '+row['path'])
if errors:
    print('\n'.join(errors))
    sys.exit(1)
print('PASS: all '+str(len(inventory))+' source files match the exported v333 snapshot.')
