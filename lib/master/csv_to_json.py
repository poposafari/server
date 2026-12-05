#!/usr/bin/env python3
"""
CSV → JSON 변환 스크립트.
server/lib/master/*.csv → client/public/master/*.json

사용법:
  python3 csv_to_json.py                  # 모든 CSV 변환
  python3 csv_to_json.py item             # item.csv만 변환
  python3 csv_to_json.py item pokemon     # 여러 파일 지정
"""

import ast
import csv
import json
import os
import sys
from pathlib import Path
from typing import Callable

MASTER_DIR = Path(__file__).parent
CLIENT_MASTER_DIR = Path(
    os.environ.get("CLIENT_MASTER_DIR", MASTER_DIR.parents[2] / "client" / "public" / "master")
)

# ── 변환 함수 ───────────────────────────────────────────────────
def _bool(v: str) -> bool:
    return v.strip().upper() == "TRUE"

def _int(v: str) -> int:
    return int(v.strip())

def _float(v: str) -> float:
    return float(v.strip())

def _str(v: str) -> str:
    return v.strip()

def _opt_str(v: str) -> str | None:
    s = v.strip()
    return s if s else None

def _opt_int(v: str) -> int | None:
    s = v.strip()
    return int(s) if s else None

_SMART_QUOTES = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'})

def _list(v: str) -> list:
    """Python 리터럴 리스트 문자열을 파싱한다 (예: "['a', 'b']" → ['a', 'b'])."""
    # CSV 에 스마트 따옴표(’, ‘) 가 섞여 있는 셀이 있어 일반 따옴표로 정규화한 뒤 파싱한다.
    s = v.strip().translate(_SMART_QUOTES)
    if not s:
        return []
    return ast.literal_eval(s)


# ── CSV id → JSON dict key 변환 ────────────────────────────────
def _pad4_or_str(v: str) -> str:
    # 숫자 id 는 4 자리로 zero-pad ("1" → "0001"), 알파넘 id 는 그대로 ("0003-mega").
    s = v.strip()
    return s.zfill(4) if s.isdigit() else s

ID_KEY_TRANSFORMS: dict[str, Callable[[str], str]] = {
    "pokemon": _pad4_or_str,
}


# ── CSV 컬럼 → 클라이언트 JSON 필드 매핑 ──────────────────────────
# (csv_col, json_key, converter)
# json_key 가 None 이면 클라이언트 JSON 에서 제외 (서버 전용).
# json_key 에 점(".") 이 포함되면 중첩 객체로 저장 (예: "rate.capture" → {rate: {capture: ...}}).

# item.csv 매핑
ITEM_MAPPING: list[tuple[str, str | None, any]] = [
    ("id",          "id",          _str),
    ("comment",     "comment",     _str),
    ("category",    "category",    _str),
    ("buy",         "buyPrice",    _int),
    ("sell",        "sellPrice",   _int),
    ("purchasable", "purchasable", _bool),
    ("sellable",    "sellable",    _bool),
    ("tier",        "tier",        _str),
    # 서버 전용 필드 — 클라이언트 JSON 에서 제외
    ("spawn_max",   None,          None),
    ("spawn_rate",  None,          None),
    ("spawnable",   None,          None),
]

# pokemon.csv 매핑
POKEMON_MAPPING: list[tuple[str, str | None, any]] = [
    # id 는 dict key 로만 사용 (entry 에는 포함하지 않음)
    ("id",           None,            None),
    ("comment",      "comment",       _str),
    ("ability",      "ability",       _list),
    ("evol_next",    "nextEvol.next", _list),
    ("evol_cost",    "nextEvol.cost", _list),
    ("form_next",    "form",          _list),
    ("form_cost",    None,            None),
    ("generation",   "generation",    _str),
    ("height_m",     "height_m",      _str),
    ("weight_kg",    "weight_kg",     _str),
    ("rate_spawn",   "rate.spawn",    _int),
    ("rate_capture", "rate.capture",  _float),
    ("rate_flee",    "rate.flee",     _float),
    ("rate_male",    "rate.male",     _float),
    ("rate_female",  "rate.female",   _float),
    ("skills",       "skills",        _list),
    ("tier",         "rank",          _str),
    ("type1",        "type1",         _str),
    ("type2",        "type2",         _str),
    ("growth_group", "growthGroup",   _str),
    ("base_exp",     "baseExp",       _int),
]

COSTUME_MAPPING: list[tuple[str, str | None, any]] = [
    ("id",          None,          None),
    ("comment",     "comment",     _str),
    ("slot",        "slot",        _str),
    ("body",        "body",        _str),
    ("ramps",       "ramps",       _int),
    ("covers_hair", "coversHair",  _bool),
    ("is_default",  "isDefault",   _bool),
    ("price",       "price",       _opt_int),
    ("default_a",   "defaultA",    _opt_str),
    ("default_b",   "defaultB",    _opt_str),
    ("layer_up",    "layers.up",    _str),
    ("layer_down",  "layers.down",  _str),
    ("layer_left",  "layers.left",  _str),
    ("layer_right", "layers.right", _str),
]

VEHICLE_MAPPING: list[tuple[str, str | None, any]] = [
    ("id",          None,           None),
    ("comment",     "comment",      _str),
    ("layer_up",    "layers.up",    _str),
    ("layer_down",  "layers.down",  _str),
    ("layer_left",  "layers.left",  _str),
    ("layer_right", "layers.right", _str),
    ("frame_w",     "frameWidth",   _int),
    ("frame_h",     "frameHeight",  _int),
    ("scale",       "scale",        _float),
    ("offset_y",    "offsetY",      _float),
    ("anim_frames", "animFrames",   _int),
    ("anim_fps",    "animFps",      _int),
]

PALETTE_MAPPING: list[tuple[str, str | None, any]] = [
    ("id",      None,       None),
    ("comment", "comment",  _str),
    ("group",   "group",    _str),
    ("c1",      "colors[]", _str),
    ("c2",      "colors[]", _str),
    ("c3",      "colors[]", _str),
    ("c4",      "colors[]", _str),
]

MAPPINGS: dict[str, list[tuple[str, str | None, any]]] = {
    "item": ITEM_MAPPING,
    "pokemon": POKEMON_MAPPING,
    "costume": COSTUME_MAPPING,
    "palette": PALETTE_MAPPING,
    "vehicle": VEHICLE_MAPPING,
}


def _set_nested(d: dict, path: str, value) -> None:
    """점(".") 으로 구분된 경로를 따라 중첩 객체에 값을 저장한다. "[]"로 끝나면 리스트에 추가한다."""
    if path.endswith("[]"):
        d.setdefault(path[:-2], []).append(value)
        return
    keys = path.split(".")
    cur = d
    for k in keys[:-1]:
        cur = cur.setdefault(k, {})
    cur[keys[-1]] = value


def convert(name: str) -> None:
    csv_path = MASTER_DIR / f"{name}.csv"
    json_path = CLIENT_MASTER_DIR / f"{name}.json"

    if not csv_path.exists():
        print(f"[SKIP] {csv_path} not found")
        return

    mapping = MAPPINGS.get(name)
    if not mapping:
        print(f"[SKIP] No mapping defined for '{name}'")
        return

    # csv_col → (json_key, converter)
    col_map: dict[str, tuple[str, any]] = {}
    for csv_col, json_key, converter in mapping:
        if json_key is not None:
            col_map[csv_col] = (json_key, converter)

    id_transform = ID_KEY_TRANSFORMS.get(name, _str)
    result: dict[str, dict] = {}

    with open(csv_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            entry: dict = {}
            for csv_col, value in row.items():
                if csv_col in col_map:
                    json_key, converter = col_map[csv_col]
                    _set_nested(entry, json_key, converter(value))

            item_id = id_transform(row.get("id", ""))
            if item_id:
                result[item_id] = entry

    CLIENT_MASTER_DIR.mkdir(parents=True, exist_ok=True)
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(f"[OK] {csv_path.name} → {json_path}  ({len(result)} entries)")


TIMES = ["dawn", "day", "dusk", "night"]
WEATHERS = ["sunny", "rainy", "stormy", "foggy", "snowy", "windy"]
ANY_BIOME = "*"
TIER_WEIGHT_TOTAL = 1_000_000


def _read_rows(name: str) -> list[dict]:
    with open(MASTER_DIR / f"{name}.csv", newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def _write_json(name: str, data, count: int) -> None:
    json_path = CLIENT_MASTER_DIR / f"{name}.json"
    CLIENT_MASTER_DIR.mkdir(parents=True, exist_ok=True)
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"[OK] {name}.csv → {json_path}  ({count} entries)")


def _load_tiers() -> list[dict]:
    tiers = []
    for i, row in enumerate(_read_rows("tier"), start=2):
        tier, weight = row["id"].strip(), row["weight"].strip()
        if not tier or not weight.isdigit():
            sys.exit(f"[ERROR] tier.csv line {i}: invalid row {tier},{weight}")
        tiers.append({"id": tier, "weight": int(weight)})
    if len({t["id"] for t in tiers}) != len(tiers):
        sys.exit("[ERROR] tier.csv: duplicated tier")
    total = sum(t["weight"] for t in tiers)
    if total != TIER_WEIGHT_TOTAL:
        sys.exit(f"[ERROR] tier.csv: weights sum to {total}, expected {TIER_WEIGHT_TOTAL}")
    return tiers


def _expand(value: str, allowed: list[str] | None, field: str, line: int) -> list[str]:
    s = value.strip()
    if s == "*":
        return list(allowed) if allowed else [ANY_BIOME]
    parts = [p.strip() for p in s.split("|")]
    if any(p == "" for p in parts):
        sys.exit(f"[ERROR] spawn.csv line {line}: empty {field} in \"{value}\"")
    if len(set(parts)) != len(parts):
        sys.exit(f"[ERROR] spawn.csv line {line}: duplicated {field} in \"{value}\"")
    if allowed:
        bad = [p for p in parts if p not in allowed]
        if bad:
            sys.exit(f"[ERROR] spawn.csv line {line}: unknown {field} {', '.join(bad)}")
    return parts


def _level(value: str, field: str, line: int) -> int:
    s = value.strip()
    if not s.isdigit() or not 1 <= int(s) <= 100:
        sys.exit(f"[ERROR] spawn.csv line {line}: invalid {field} \"{value}\"")
    return int(s)


def convert_tier() -> None:
    tiers = _load_tiers()
    _write_json("tier", tiers, len(tiers))


def convert_spawn() -> None:
    tier_names = {t["id"] for t in _load_tiers()}
    pokemon_tier = {_pad4_or_str(r["id"]): r["tier"].strip() for r in _read_rows("pokemon")}
    seen: dict[tuple[str, str, str], set[str]] = {}
    result = []

    for line, row in enumerate(_read_rows("spawn"), start=2):
        pid = _pad4_or_str(row["id"])
        tier = pokemon_tier.get(pid)
        if tier is None:
            sys.exit(f"[ERROR] spawn.csv line {line}: unknown pokemon {row['id']}")
        if tier not in tier_names:
            sys.exit(f"[ERROR] spawn.csv line {line}: pokemon {row['id']} has tier {tier} missing in tier.csv")
        min_level = _level(row["minLevel"], "minLevel", line)
        max_level = _level(row["maxLevel"], "maxLevel", line)
        if min_level > max_level:
            sys.exit(f"[ERROR] spawn.csv line {line}: minLevel {min_level} > maxLevel {max_level}")

        times = _expand(row["time"], TIMES, "time", line)
        weathers = _expand(row["weather"], WEATHERS, "weather", line)
        biomes = _expand(row["biome"], None, "biome", line)

        for t in times:
            for w in weathers:
                used = seen.setdefault((t, w, pid), set())
                for b in biomes:
                    clash = b in used or (used if b == ANY_BIOME else ANY_BIOME in used)
                    if clash:
                        sys.exit(f"[ERROR] spawn.csv line {line}: pokemon {row['id']} already spawns at {t}/{w}/{b}")
                    used.add(b)

        result.append({
            "id": pid,
            "time": times,
            "weather": weathers,
            "biome": biomes,
            "minLevel": min_level,
            "maxLevel": max_level,
        })

    _write_json("spawn", result, len(result))


SPECIAL_CONVERTERS: dict[str, Callable[[], None]] = {
    "tier": convert_tier,
    "spawn": convert_spawn,
}


def main() -> None:
    targets = sys.argv[1:] if len(sys.argv) > 1 else list(MAPPINGS.keys()) + list(SPECIAL_CONVERTERS.keys())
    for name in targets:
        special = SPECIAL_CONVERTERS.get(name)
        if special:
            special()
        else:
            convert(name)


if __name__ == "__main__":
    main()
