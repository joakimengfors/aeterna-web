#!/usr/bin/env bash
# Rebuild all player boards. Usage: build.sh <src dir> <cache dir> [--full]
# --full re-renders every part from the PSD first (slow, ~6 min).
set -e
SRC="$1"; CACHE="$2"
ROOT="E:/projects/aeterna-web-logic"
PSD="$ROOT/physical prototype/Elemental_cards_120x205.psd"
ICONS="$ROOT/rulebook/img"
OUT="$ROOT/physical prototype/boards"
mkdir -p "$CACHE"
if [ "$3" = "--full" ]; then rm -f "$CACHE"/*.psd.png; python -I "$SRC/render_parts.py" "$PSD" "$CACHE"; fi
python -I "$SRC/render_skills_notitle.py" "$PSD" "$CACHE"
python -I "$SRC/fix_text.py"   "$PSD" "$CACHE" "$SRC/fonts" "$ICONS/minion.png"
python -I "$SRC/fix_4p.py"     "$PSD" "$CACHE" "$SRC/fonts" "$ICONS/minion.png"
python -I "$SRC/fix_air.py"    "$PSD" "$CACHE" "$SRC/fonts"
python -I "$SRC/recolor_or.py" "$PSD" "$CACHE"
python -I "$SRC/fix_wf.py"     "$PSD" "$CACHE" "$SRC/fonts"
python -I "$SRC/make_aeterna.py" "$PSD" "$CACHE" "$SRC/fonts" "$ROOT/public/assets/characters/elementals_illustration (aeterna).png" "$ICONS/special.png"
python -I "$SRC/layout.py" "$CACHE" "$ICONS" "$OUT" 248 0.16 "$SRC/move.png"
# previews: physical prototype/_preview_*.png
