# GeoGuard Tier 2 — Specialized CPU Spam Classifier (`ml_pipeline`)

This directory contains the end-to-end data creation, fine-tuning, INT8 ONNX quantization, and CPU benchmarking pipeline for GeoGuard's **Tier 2 Specialized Incident Spam Classifier**.

## Why a Specialized Model?

GeoGuard uses a **two-tier server-side spam filter** on `POST /api/incidents`:

```text
Incoming Report (category, title, description)
        │
        ▼
┌─────────────────────────────────────────────┐
│ Tier 1: Local EmbeddingGemma (Ollama)       │
│ • Instant hygiene pre-check (<1 ms)         │
│ • Cosine similarity vs 35 category/spam     │
│   prototypes (~120 ms)                      │
│ • Clear genuine  ──▶ PASS (201)             │
│ • Clear spam     ──▶ REJECT (400)           │
│ • Borderline     ──▶ ESCALATE ──┐           │
└─────────────────────────────────┼───────────┘
                                  ▼
┌─────────────────────────────────────────────┐
│ Tier 2: Fine-Tuned DeBERTa-v3-xsmall (CPU)  │
│ • 3-class decision head:                    │
│     0 = genuine   (real safety incident)    │
│     1 = spam      (promo/scam/test/gibberish│
│     2 = off_topic (casual chat/metaphor)    │
│ • INT8 Quantized ONNX (~50 MB)              │
│ • 10–25 ms inference on CPU (no GPU needed) │
└─────────────────────────────────────────────┘
```

### Model Choice: `microsoft/deberta-v3-xsmall`
- **Open-weight & non-gated** on Hugging Face.
- **22M backbone parameters** (disentangled attention excels at short, noisy, typo-heavy user reports and subtle sarcasm/metaphors like *"my mixtape is fire"* vs *"building is on fire"*).
- **INT8 ONNX footprint:** ~50 MB on disk, <150 MB RAM, **10–25 ms on CPU**.
- **Calibrated probabilities:** Deterministic decision thresholds tuned for **very low false positives** so genuine emergencies are never wrongly blocked.

---

## Directory Structure

```text
ml_pipeline/
├── README.md                                  # Architecture, datasets, and workflow
├── requirements.txt                           # Python dependencies for local/Colab runs
├── data_pipeline/
│   └── build_dataset.py                       # Internet dataset ingestion + GeoGuard domain synthesis
├── training/
│   └── train_deberta.py                       # Fine-tuning + evaluation + INT8 ONNX export
├── evaluation/
│   └── evaluate_onnx.py                       # CPU latency benchmark & error analysis
└── notebooks/
    └── train_geoguard_tier2_colab.ipynb       # One-click Google Colab T4 training notebook
```

---

## Data Creation Pipeline

`data_pipeline/build_dataset.py` builds a balanced, deduplicated, stratified dataset combining **3 open Hugging Face datasets** with **GeoGuard-specific domain & hard-negative synthesis**:

| Source | Type | Mapped Labels | Purpose |
|---|---|---|---|
| `venetis/disaster_tweets` | Public (HF) | `target=1 → genuine`, `target=0 → off_topic` | Real emergency language + hard metaphorical negatives (*"ablaze"*, *"crash"*, *"fire"*) |
| `ucirvine/sms_spam` | Public (HF) | `label=1 → spam`, `label=0 → off_topic` | Real-world scam/promo spam + casual conversational text |
| `Deysi/spam-detection-dataset` | Public (HF) | `spam → spam`, `not_spam → off_topic` | Modern promotional, phishing, and link spam |
| GeoGuard Domain Generator | Synthetic | `genuine`, `spam`, `off_topic` | All 10 GeoGuard categories, short/typo urgent reports, prank/test posts, keyboard gibberish, borderline edge cases |

Every sample is formatted into the exact inference schema used by the backend:
```text
[category: fire] Smoke coming from apartment | Flames visible on 3rd floor, residents evacuating
```

---

## How to Train on Google Colab (Free T4 GPU, ~4 Minutes)

1. Open [train_geoguard_tier2_colab.ipynb](notebooks/train_geoguard_tier2_colab.ipynb) in Google Colab (`Runtime → Change runtime type → T4 GPU`).
2. Run all cells — the notebook will:
   - Install dependencies
   - Pull all 3 internet datasets + generate GeoGuard domain samples (`train` / `val` / `test`)
   - Fine-tune `microsoft/deberta-v3-xsmall` with class-weighted cross-entropy
   - Evaluate Precision, Recall, Macro-F1, Confusion Matrix, and CPU inference latency
   - Export an INT8 quantized ONNX bundle (`tier2-spam-classifier.zip`) and trigger download
3. Extract `tier2-spam-classifier.zip` into:
   ```text
   backend/models/tier2-spam-classifier/
   ```

## Local CLI Usage (Optional)

```bash
cd ml_pipeline
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt

# 1. Build dataset (downloads HF datasets + generates domain samples)
python data_pipeline/build_dataset.py --output-dir ./data --max-per-class 2500

# 2. Fine-tune and export INT8 ONNX
python training/train_deberta.py --data-dir ./data --output-dir ./artifacts/tier2-spam-classifier --export-onnx

# 3. Benchmark exported INT8 ONNX model on CPU
python evaluation/evaluate_onnx.py --model-dir ./artifacts/tier2-spam-classifier/onnx --test-file ./data/test.jsonl
```
