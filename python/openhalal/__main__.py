"""Command line: openhalal "sugar, pork gelatin"  or  openhalal --barcode 3103220009208"""
import argparse
import json
import sys
import urllib.request

from . import check

ICONS = {"halal_certified": "HALAL CERTIFIED", "no_forbidden": "NO FORBIDDEN INGREDIENT (not certified)",
         "doubtful": "DOUBTFUL", "haram": "HARAM", "unknown": "UNKNOWN (no ingredient list)"}


def from_barcode(code: str) -> dict:
    url = f"https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,ingredients_text,labels_tags,additives_tags,ingredients_tags"
    req = urllib.request.Request(url, headers={"User-Agent": "openhalal-cli/0.1"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    if data.get("status") != 1:
        sys.exit(f"Product {code} not found on Open Food Facts.")
    return data["product"]


def main(argv=None):
    p = argparse.ArgumentParser(prog="openhalal", description="Screen an ingredient list for haram or doubtful ingredients.")
    p.add_argument("ingredients", nargs="?", default="", help="ingredient list, any supported language")
    p.add_argument("--barcode", help="look the product up on Open Food Facts")
    p.add_argument("--lang", default="en", help="language of the explanations (en, fr)")
    p.add_argument("--json", action="store_true", help="print JSON")
    a = p.parse_args(argv)

    if a.barcode:
        prod = from_barcode(a.barcode)
        r = check(prod.get("ingredients_text", ""), prod.get("labels_tags", []), prod.get("additives_tags", []), prod.get("ingredients_tags", []))
        name = prod.get("product_name", a.barcode)
    else:
        r = check(a.ingredients)
        name = None

    if a.json:
        print(json.dumps(r.to_dict(a.lang), ensure_ascii=False, indent=2))
        return
    if name:
        print(name)
    print(ICONS[r.verdict])
    for x in r.reasons:
        print(f"  - [{x.level}] {x.found}: {x.text(a.lang)}")


if __name__ == "__main__":
    main()
