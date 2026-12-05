"""
CPU Benchmark & Accuracy Verification for GeoGuard Tier 2 INT8 ONNX Model.

Measures:
  - Test-set Accuracy, Macro-F1, Genuine Recall, Confusion Matrix
  - CPU single-request latency (mean, p50, p95 in ms)
  - Sample predictions on realistic borderline GeoGuard reports
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from transformers import AutoTokenizer

ID2LABEL = {0: "genuine", 1: "spam", 2: "off_topic"}


def softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=-1, keepdims=True)


def load_session(model_dir: Path):
    model_path = model_dir / "model_quantized.onnx"
    if not model_path.exists():
        model_path = model_dir / "model.onnx"
    if not model_path.exists():
        raise FileNotFoundError(f"No ONNX model found in {model_dir}")

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 4
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session = ort.InferenceSession(
        str(model_path), sess_options=opts, providers=["CPUExecutionProvider"]
    )
    tokenizer = AutoTokenizer.from_pretrained(str(model_dir))
    return session, tokenizer, model_path


def predict_one(session, tokenizer, text: str, max_length: int = 160):
    enc = tokenizer(text, return_tensors="np", truncation=True, max_length=max_length)
    input_names = {inp.name for inp in session.get_inputs()}
    feed = {k: v.astype(np.int64) for k, v in enc.items() if k in input_names}

    t0 = time.perf_counter()
    logits = session.run(None, feed)[0]
    elapsed_ms = (time.perf_counter() - t0) * 1000.0

    probs = softmax(logits)[0]
    pred_id = int(np.argmax(probs))
    return pred_id, probs, elapsed_ms


def main():
    parser = argparse.ArgumentParser(description="Evaluate INT8 ONNX model on CPU")
    parser.add_argument("--model-dir", type=str, required=True)
    parser.add_argument("--test-file", type=str, default=None)
    parser.add_argument("--max-length", type=int, default=160)
    args = parser.parse_args()

    model_dir = Path(args.model_dir)
    session, tokenizer, model_path = load_session(model_dir)
    size_mb = model_path.stat().st_size / (1024 * 1024)
    print(f"Loaded CPU ONNX model: {model_path.name} ({size_mb:.1f} MB)")

    if args.test_file:
        rows = []
        with Path(args.test_file).open("r", encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    rows.append(json.loads(line))

        y_true, y_pred, latencies = [], [], []
        errors = []
        for r in rows:
            pred_id, probs, ms = predict_one(session, tokenizer, r["text"], args.max_length)
            y_true.append(int(r["label"]))
            y_pred.append(pred_id)
            latencies.append(ms)
            if pred_id != int(r["label"]) and len(errors) < 10:
                errors.append({
                    "text": r["text"][:120],
                    "true": ID2LABEL[int(r["label"])],
                    "pred": ID2LABEL[pred_id],
                    "conf": round(float(probs[pred_id]), 3),
                })

        print("\nCPU ONNX Test Evaluation:")
        print(classification_report(y_true, y_pred, target_names=["genuine", "spam", "off_topic"], digits=4))
        print("Confusion Matrix:", confusion_matrix(y_true, y_pred).tolist())
        print(f"Accuracy: {accuracy_score(y_true, y_pred):.4f} | Macro-F1: {f1_score(y_true, y_pred, average='macro'):.4f}")
        print(
            f"CPU Latency (N={len(latencies)}): "
            f"mean={np.mean(latencies):.1f}ms | p50={np.percentile(latencies, 50):.1f}ms | p95={np.percentile(latencies, 95):.1f}ms"
        )
        if errors:
            print("\nSample Misclassifications:")
            for e in errors[:5]:
                print(" ", e)

    smoke_samples = [
        "[category: fire] Smoke from third floor apartment | Residents running out, flames visible",
        "[category: medical] man fell down hurt leg | bleeding need help fast",
        "[category: other] Something weird outside | Loud bang and smell of gas near station",
        "[category: other] Free crypto giveaway | Click link to win 5000 dollars now",
        "[category: fire] My mixtape is fire | Check out my soundcloud link bro",
        "[category: noise] Good morning everyone | Have a great sunny day ahead",
    ]
    print("\nSmoke Test Predictions (CPU):")
    for text in smoke_samples:
        pred_id, probs, ms = predict_one(session, tokenizer, text, args.max_length)
        print(
            f"  [{ID2LABEL[pred_id]:9s} p={probs[pred_id]:.3f} | {ms:5.1f}ms] {text}"
        )


if __name__ == "__main__":
    main()
