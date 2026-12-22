#!/usr/bin/env python3
"""Собирает app/src/main/assets/web/licenses.js из licenses/*.txt (тексты для «О приложении → Лицензии»)."""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
src = root / 'licenses'
# ключ - то, что записано в Look.PIECE_SETS[].license и в разделе движка/звуков
files = {'AGPL-3.0': 'AGPL-3.0.txt', 'AGPL-3.0+': 'AGPL-3.0.txt', 'GPL-2.0+': 'GPL-2.0.txt', 'GPL-3.0+': 'GPL-3.0.txt',
         'Apache-2.0': 'Apache-2.0.txt', 'CC0-1.0': 'CC0-1.0.txt', 'MIT': 'MIT.txt'}
texts = {k: (src / v).read_text(encoding='utf-8').strip() for k, v in files.items()}
out = root / 'app/src/main/assets/web/licenses.js'
out.write_text('/* Создано tools/make_licenses.py из licenses/*.txt, руками не правится */\nwindow.LicenseTexts=' + json.dumps(texts, ensure_ascii=False) + ';\n', encoding='utf-8')
print(out, out.stat().st_size, 'bytes')
