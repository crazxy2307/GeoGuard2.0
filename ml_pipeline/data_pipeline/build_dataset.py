"""
GeoGuard Tier 2 Data Creation Pipeline.

Combines 3 open Hugging Face datasets with GeoGuard-specific domain templates,
typo/urgency augmentations, and hard negatives into a balanced, deduplicated,
stratified 3-class dataset:
  0 = genuine   (legitimate safety/incident report)
  1 = spam      (promotional, scam, prank, test post, gibberish)
  2 = off_topic (casual chat, greetings, non-safety metaphors)

Output:
  <output_dir>/train.jsonl
  <output_dir>/val.jsonl
  <output_dir>/test.jsonl
  <output_dir>/dataset_stats.json
"""

import argparse
import hashlib
import json
import os
import random
import re
from collections import Counter
from pathlib import Path

from datasets import load_dataset
from sklearn.model_selection import train_test_split

LABEL_TO_ID = {"genuine": 0, "spam": 1, "off_topic": 2}
ID_TO_LABEL = {v: k for k, v in LABEL_TO_ID.items()}

VALID_CATEGORIES = [
    "accident",
    "crime",
    "hazard",
    "weather",
    "fire",
    "medical",
    "infrastructure",
    "traffic",
    "noise",
    "other",
]

CATEGORY_KEYWORDS = {
    "fire": ["fire", "smoke", "flame", "blaze", "wildfire", "burn", "arson", "explosion"],
    "accident": ["crash", "collision", "accident", "wreck", "derail", "pileup", "hit", "overturned"],
    "weather": ["flood", "storm", "tornado", "hurricane", "earthquake", "typhoon", "blizzard", "landslide", "rain", "wind", "hail"],
    "crime": ["shooting", "robbery", "attack", "theft", "stolen", "gun", "knife", "assault", "bomb", "terror", "police", "hostage"],
    "medical": ["injured", "injury", "ambulance", "bleeding", "unconscious", "hospital", "casualty", "fatal", "paramedic", "seizure"],
    "hazard": ["leak", "toxic", "chemical", "sinkhole", "fallen", "debris", "wire", "gas", "spill", "radiation", "collapse"],
    "infrastructure": ["power", "outage", "bridge", "blackout", "water main", "pothole", "signal", "grid", "pipe"],
    "traffic": ["traffic", "blocked", "jam", "closure", "detour", "stalled", "highway", "lane"],
    "noise": ["loud", "siren", "alarm", "fireworks", "gunshots", "disturbance", "party"],
}


def clean_text(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"http\S+|www\.\S+", " [URL] ", text)
    text = re.sub(r"@\w+", "", text)
    text = re.sub(r"#(\w+)", r"\1", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def infer_category(text: str, rng: random.Random) -> str:
    low = text.lower()
    for cat, kws in CATEGORY_KEYWORDS.items():
        if any(kw in low for kw in kws):
            return cat
    return rng.choice(VALID_CATEGORIES)


def format_geoguard_input(category: str, title: str, description: str = "") -> str:
    title = title.strip()
    description = description.strip()
    if description:
        return f"[category: {category}] {title} | {description}"
    return f"[category: {category}] {title}"


def split_title_description(text: str):
    """Split a single internet text into realistic (title, description) fields."""
    sentences = re.split(r"(?<=[.!?])\s+", text)
    if len(sentences) >= 2 and len(sentences[0]) <= 110:
        return sentences[0][:100], " ".join(sentences[1:])[:300]
    words = text.split()
    if len(words) > 10:
        cut = min(9, len(words) // 2)
        return " ".join(words[:cut])[:100], " ".join(words[cut:])[:300]
    return text[:100], ""


def load_internet_datasets(rng: random.Random):
    """Fetch and normalize samples from 3 open Hugging Face datasets."""
    records = []

    # 1. venetis/disaster_tweets -> real emergency incidents (genuine) + metaphorical/casual tweets (off_topic)
    print("Loading venetis/disaster_tweets ...")
    ds_disaster = load_dataset("venetis/disaster_tweets", split="train")
    for row in ds_disaster:
        txt = clean_text(row.get("text", ""))
        if len(txt) < 12:
            continue
        title, desc = split_title_description(txt)
        cat = infer_category(txt, rng)
        label = "genuine" if int(row.get("target", 0)) == 1 else "off_topic"
        records.append({
            "text": format_geoguard_input(cat, title, desc),
            "label": LABEL_TO_ID[label],
            "label_name": label,
            "category": cat,
            "source": "venetis/disaster_tweets",
        })

    # 2. ucirvine/sms_spam -> real SMS spam (spam) + casual messages (off_topic)
    print("Loading ucirvine/sms_spam ...")
    ds_sms = load_dataset("ucirvine/sms_spam", split="train")
    for row in ds_sms:
        txt = clean_text(row.get("sms", ""))
        if len(txt) < 8:
            continue
        title, desc = split_title_description(txt)
        cat = rng.choice(VALID_CATEGORIES)
        label = "spam" if int(row.get("label", 0)) == 1 else "off_topic"
        records.append({
            "text": format_geoguard_input(cat, title, desc),
            "label": LABEL_TO_ID[label],
            "label_name": label,
            "category": cat,
            "source": "ucirvine/sms_spam",
        })

    # 3. Deysi/spam-detection-dataset -> modern promo/scam spam (spam) + general non-safety text (off_topic)
    print("Loading Deysi/spam-detection-dataset ...")
    ds_deysi = load_dataset("Deysi/spam-detection-dataset", split="train")
    for row in ds_deysi:
        txt = clean_text(row.get("text", ""))
        if len(txt) < 10:
            continue
        title, desc = split_title_description(txt)
        cat = rng.choice(VALID_CATEGORIES)
        raw_lbl = str(row.get("label", "")).lower().strip()
        label = "spam" if raw_lbl == "spam" else "off_topic"
        records.append({
            "text": format_geoguard_input(cat, title, desc),
            "label": LABEL_TO_ID[label],
            "label_name": label,
            "category": cat,
            "source": "Deysi/spam-detection-dataset",
        })

    return records


def build_geoguard_domain_samples(rng: random.Random):
    """
    Generate GeoGuard-specific incident reports, short/typo urgent alerts,
    prank/test spam, keyboard gibberish, and borderline hard negatives.
    """
    locations = [
        "Main St", "5th Ave", "Central Station", "Ring Road", "Park Blvd",
        "Market Square", "Highway 40", "North Bridge", "Sector 14", "Bus Stand",
        "Oak Lane", "Airport Road", "University Gate", "Metro Exit 2", "Harbor Rd",
    ]

    genuine_templates = {
        "accident": [
            ("Two cars collided near {loc}", "Front bumpers crushed, airbags deployed, traffic blocked"),
            ("Bike hit by delivery van at {loc}", "Rider injured on pavement, people calling ambulance"),
            ("car crash on {loc} pls send help", "3 vehicles involved right lane blocked"),
            ("Bus rear-ended taxi near {loc}", "Minor injuries, glass scattered across road"),
            ("Overturned truck at {loc}", "Cargo spilled across two lanes, avoid this route"),
        ],
        "crime": [
            ("Phone snatching reported near {loc}", "Two guys on scooter grabbed a bag and sped away"),
            ("Car window smashed at {loc} parking", "Multiple vehicles broken into in the last hour"),
            ("Suspicious person with knife near {loc}", "Shouting at pedestrians outside the entrance"),
            ("Shop robbery in progress at {loc}", "Police sirens heard approaching, stay clear"),
            ("Bicycle stolen outside {loc}", "Lock cut with bolt cutters, suspect ran north"),
        ],
        "fire": [
            ("Thick black smoke from building on {loc}", "Flames visible on third floor, people evacuating"),
            ("Parked car caught fire near {loc}", "Loud pop heard, fire spreading toward bushes"),
            ("Electrical transformer sparked fire at {loc}", "Sparks falling onto street, power flickered"),
            ("Kitchen fire at restaurant on {loc}", "Smoke filling street, fire engine requested"),
            ("Brush fire near {loc}", "Dry grass burning fast due to strong wind"),
        ],
        "medical": [
            ("Elderly man collapsed at {loc}", "Unconscious on sidewalk, bystanders doing CPR"),
            ("Cyclist fell badly near {loc}", "Heavy bleeding from head, ambulance needed fast"),
            ("man fell down hurt leg at {loc}", "bleeding cant walk need help"),
            ("Person having seizure near {loc}", "Crowd gathered, paramedics on the way"),
            ("Heatstroke victim fainted at {loc}", "Needs water and immediate medical attention"),
        ],
        "hazard": [
            ("Downed power line across {loc}", "Live wire sparking on wet asphalt, do not approach"),
            ("Strong gas smell near {loc}", "Hissing sound from underground pipe, evacuating"),
            ("Large tree branch fell on {loc}", "Completely blocking pedestrian walkway and bike lane"),
            ("Open manhole without cover on {loc}", "Very dark area, dangerous for bikes and cars"),
            ("Oil spill on curve at {loc}", "Two scooters already slipped, road very slick"),
        ],
        "weather": [
            ("Flash flooding under bridge at {loc}", "Water knee deep, cars stalled in underpass"),
            ("Heavy hailstorm hitting {loc}", "Visibility near zero, drivers pulling over"),
            ("Landslide mud blocking {loc}", "Rocks and mud slid down hillside after heavy rain"),
            ("Black ice forming on {loc}", "Multiple cars skidding near the overpass"),
            ("Severe wind gusts knocking signs down at {loc}", "Metal hoarding loose near bus stop"),
        ],
        "infrastructure": [
            ("Power outage across {loc}", "All streetlights and traffic signals completely dead"),
            ("Burst water main flooding {loc}", "Water gushing out of cracked pavement"),
            ("Huge pothole on {loc}", "Already blew out two car tires this morning"),
            ("Traffic lights stuck on red at {loc}", "Intersection gridlocked, near misses happening"),
            ("Broken guardrail along {loc} bridge", "Exposed drop-off near pedestrian lane"),
        ],
        "traffic": [
            ("Major road closure at {loc}", "Police redirecting all traffic onto side streets"),
            ("Stalled semi truck blocking {loc}", "40 minute delay building up southbound"),
            ("Heavy bumper to bumper jam near {loc}", "Construction narrowed highway to single lane"),
            ("Protest march blocking {loc}", "All buses diverted until further notice"),
        ],
        "noise": [
            ("Illegal fireworks right next to {loc}", "Loud explosions shaking windows at 2am"),
            ("Continuous industrial alarm at {loc}", "Blaring for over 45 minutes nonstop"),
            ("Loud street fight outside {loc}", "Shouting and glass breaking near apartment gate"),
        ],
        "other": [
            ("Lost young child found near {loc}", "Wearing blue jacket, security notified"),
            ("Unattended suitcase left at {loc}", "Sitting alone by ticket counter for 30 mins"),
            ("Aggressive stray dog chasing joggers at {loc}", "Bit one person near the park entrance"),
            ("Something burning smell near {loc}", "Not sure exact building yet but smoke haze visible"),
        ],
    }

    spam_samples = [
        ("Free crypto giveaway", "Click link to win 5000 USDT instantly no deposit"),
        ("test 123", "testing app hello world ignore this"),
        ("test post", "just checking if map pin shows up"),
        ("Follow my instagram", "Check out my new youtube video and subscribe"),
        ("Buy cheap followers", "Boost your tiktok and insta today 90 percent off"),
        ("asdfghjkl", "qwertyzxcvbnm random typing"),
        ("blah blah blah", "nothing happened just bored testing buttons"),
        ("Earn 500 dollars from home", "DM me on whatsapp for easy daily income"),
        ("Fake fire lol", "haha prank alert nothing is actually burning"),
        ("My mixtape is fire", "Drop by my soundcloud link this beat is crazy"),
        ("Hot singles in your area", "Click here now to chat tonight"),
        ("Discount pills online", "Fast shipping no prescription needed order today"),
        ("123456789", "test test test working or not"),
        ("Subscribe to my gaming channel", "Live streaming tonight join the giveaway"),
        ("Urgent lottery winner", "You won 1 million claim prize with bank details"),
        ("xkcdjfhg", "plmoknijbuhvygc"),
        ("hello testing", "checking backend api response"),
        ("prank call sos", "just messing around with my friends haha"),
    ]

    off_topic_samples = [
        ("Good morning everyone", "Hope you all have a wonderful and productive day"),
        ("Best pizza place nearby?", "Looking for good dinner recommendations around here"),
        ("Nice sunset today", "The sky looks amazing from my balcony right now"),
        ("Anyone want to play football", "Meeting at the park around 6pm if anyone is free"),
        ("Traffic was fine today", "Made it to work 10 minutes early for once"),
        ("Happy birthday Sam", "Wishing you an awesome year ahead bro"),
        ("What time does the mall close", "Trying to pick up groceries before heading home"),
        ("Love this weather", "Finally cool breeze after a hot week"),
        ("Just got a new coffee maker", "Best espresso I have had all month"),
        ("Anyone watching the match tonight", "Looks like it will be a close game"),
        ("Hello from downtown", "Just downloaded this app looks cool"),
        ("Movie review", "The new sci-fi movie was actually pretty great"),
    ]

    records = []

    for cat, templates in genuine_templates.items():
        for title_tpl, desc_tpl in templates:
            for loc in rng.sample(locations, k=min(6, len(locations))):
                title = title_tpl.format(loc=loc)
                desc = desc_tpl.format(loc=loc)
                # Include both full and title-only variants
                records.append({
                    "text": format_geoguard_input(cat, title, desc),
                    "label": LABEL_TO_ID["genuine"],
                    "label_name": "genuine",
                    "category": cat,
                    "source": "geoguard_domain",
                })
                if rng.random() < 0.35:
                    records.append({
                        "text": format_geoguard_input(cat, title, ""),
                        "label": LABEL_TO_ID["genuine"],
                        "label_name": "genuine",
                        "category": cat,
                        "source": "geoguard_domain",
                    })

    for title, desc in spam_samples:
        for cat in rng.sample(VALID_CATEGORIES, k=4):
            records.append({
                "text": format_geoguard_input(cat, title, desc),
                "label": LABEL_TO_ID["spam"],
                "label_name": "spam",
                "category": cat,
                "source": "geoguard_domain",
            })

    for title, desc in off_topic_samples:
        for cat in rng.sample(VALID_CATEGORIES, k=4):
            records.append({
                "text": format_geoguard_input(cat, title, desc),
                "label": LABEL_TO_ID["off_topic"],
                "label_name": "off_topic",
                "category": cat,
                "source": "geoguard_domain",
            })

    return records


def deduplicate(records):
    seen = set()
    unique = []
    for r in records:
        key = hashlib.md5(r["text"].lower().strip().encode("utf-8")).hexdigest()
        if key not in seen:
            seen.add(key)
            unique.append(r)
    return unique


def balance_dataset(records, max_per_class: int, rng: random.Random):
    by_label = {0: [], 1: [], 2: []}
    for r in records:
        by_label[r["label"]].append(r)

    balanced = []
    for lbl, items in by_label.items():
        rng.shuffle(items)
        # Keep all geoguard_domain samples first, then fill remaining quota from internet datasets
        domain_items = [x for x in items if x["source"] == "geoguard_domain"]
        internet_items = [x for x in items if x["source"] != "geoguard_domain"]
        quota = min(max_per_class, len(items))
        selected = domain_items[:quota]
        if len(selected) < quota:
            selected.extend(internet_items[: quota - len(selected)])
        balanced.extend(selected)

    rng.shuffle(balanced)
    return balanced


def write_jsonl(path: Path, rows):
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main():
    parser = argparse.ArgumentParser(description="Build GeoGuard Tier 2 spam classifier dataset")
    parser.add_argument("--output-dir", type=str, default="./data")
    parser.add_argument("--max-per-class", type=int, default=2500)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--domain-only", action="store_true", help="Skip Hugging Face downloads (offline test)")
    args = parser.parse_args()

    rng = random.Random(args.seed)
    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    all_records = build_geoguard_domain_samples(rng)
    if not args.domain_only:
        all_records.extend(load_internet_datasets(rng))

    all_records = deduplicate(all_records)
    balanced = balance_dataset(all_records, args.max_per_class, rng)

    labels = [r["label"] for r in balanced]
    train_rows, temp_rows = train_test_split(
        balanced, test_size=0.20, random_state=args.seed, stratify=labels
    )
    temp_labels = [r["label"] for r in temp_rows]
    val_rows, test_rows = train_test_split(
        temp_rows, test_size=0.50, random_state=args.seed, stratify=temp_labels
    )

    write_jsonl(out_dir / "train.jsonl", train_rows)
    write_jsonl(out_dir / "val.jsonl", val_rows)
    write_jsonl(out_dir / "test.jsonl", test_rows)

    stats = {
        "total": len(balanced),
        "splits": {"train": len(train_rows), "val": len(val_rows), "test": len(test_rows)},
        "label_distribution": dict(Counter(r["label_name"] for r in balanced)),
        "source_distribution": dict(Counter(r["source"] for r in balanced)),
        "label_map": LABEL_TO_ID,
    }
    with (out_dir / "dataset_stats.json").open("w", encoding="utf-8") as f:
        json.dump(stats, f, indent=2)

    print("\nDataset build complete:")
    print(json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
