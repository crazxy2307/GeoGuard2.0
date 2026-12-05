"""
Fine-tune microsoft/deberta-v3-xsmall for GeoGuard Tier 2 Incident Spam Classification
and export an INT8 quantized ONNX model optimized for fast CPU inference.
"""

import argparse
import json
import shutil
from pathlib import Path

import numpy as np
import torch
from datasets import Dataset
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)
from transformers import (
    AutoModelForSequenceClassification,
    AutoTokenizer,
    DataCollatorWithPadding,
    EarlyStoppingCallback,
    Trainer,
    TrainingArguments,
)

LABEL2ID = {"genuine": 0, "spam": 1, "off_topic": 2}
ID2LABEL = {0: "genuine", 1: "spam", 2: "off_topic"}


def load_jsonl(path: Path):
    rows = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def compute_metrics(eval_pred):
    logits, labels = eval_pred
    preds = np.argmax(logits, axis=-1)
    acc = accuracy_score(labels, preds)
    macro_f1 = f1_score(labels, preds, average="macro")
    _, recall, f1, _ = precision_recall_fscore_support(
        labels, preds, labels=[0, 1, 2], zero_division=0
    )
    return {
        "accuracy": round(float(acc), 4),
        "macro_f1": round(float(macro_f1), 4),
        "genuine_recall": round(float(recall[0]), 4),
        "spam_f1": round(float(f1[1]), 4),
        "off_topic_f1": round(float(f1[2]), 4),
    }


class SafetyWeightedTrainer(Trainer):
    """Slightly prioritizes genuine recall so real emergencies are rarely misclassified as spam."""

    def __init__(self, class_weights=None, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.class_weights = class_weights

    def compute_loss(self, model, inputs, return_outputs=False, **kwargs):
        labels = inputs.pop("labels")
        outputs = model(**inputs)
        logits = outputs.logits
        weight = (
            torch.tensor(self.class_weights, dtype=logits.dtype, device=logits.device)
            if self.class_weights is not None
            else None
        )
        loss_fn = torch.nn.CrossEntropyLoss(weight=weight)
        loss = loss_fn(logits.view(-1, self.model.config.num_labels), labels.view(-1))
        return (loss, outputs) if return_outputs else loss


def export_quantized_onnx(pytorch_dir: Path, onnx_dir: Path, max_length: int = 160):
    """Export fine-tuned PyTorch checkpoint to FP32 ONNX, then apply INT8 dynamic quantization."""
    from onnxruntime.quantization import QuantType, quantize_dynamic

    onnx_dir.mkdir(parents=True, exist_ok=True)
    fp32_tmp = onnx_dir / "_fp32_tmp"
    if fp32_tmp.exists():
        shutil.rmtree(fp32_tmp)
    fp32_tmp.mkdir(parents=True, exist_ok=True)

    tokenizer = AutoTokenizer.from_pretrained(str(pytorch_dir))
    tokenizer.save_pretrained(str(onnx_dir))
    fp32_model_path = fp32_tmp / "model.onnx"

    try:
        from optimum.onnxruntime import ORTModelForSequenceClassification

        print(f"Exporting FP32 ONNX via Optimum from {pytorch_dir} ...")
        ort_model = ORTModelForSequenceClassification.from_pretrained(
            str(pytorch_dir), export=True
        )
        ort_model.save_pretrained(str(fp32_tmp))
        shutil.copy2(fp32_tmp / "config.json", onnx_dir / "config.json")
    except ImportError:
        print(f"Exporting FP32 ONNX via torch.onnx.export from {pytorch_dir} ...")
        pt_model = AutoModelForSequenceClassification.from_pretrained(str(pytorch_dir))
        pt_model.eval().cpu()
        shutil.copy2(pytorch_dir / "config.json", onnx_dir / "config.json")

        dummy = tokenizer(
            "[category: fire] Smoke coming from building | Flames visible",
            return_tensors="pt",
            truncation=True,
            max_length=max_length,
        )
        input_names = ["input_ids", "attention_mask"]
        inputs = (dummy["input_ids"], dummy["attention_mask"])
        dynamic_axes = {
            "input_ids": {0: "batch", 1: "sequence"},
            "attention_mask": {0: "batch", 1: "sequence"},
            "logits": {0: "batch"},
        }
        if "token_type_ids" in dummy:
            input_names.append("token_type_ids")
            inputs = inputs + (dummy["token_type_ids"],)
            dynamic_axes["token_type_ids"] = {0: "batch", 1: "sequence"}

        with torch.no_grad():
            torch.onnx.export(
                pt_model,
                inputs,
                str(fp32_model_path),
                input_names=input_names,
                output_names=["logits"],
                dynamic_axes=dynamic_axes,
                opset_version=14,
                do_constant_folding=True,
            )

    int8_model_path = onnx_dir / "model_quantized.onnx"
    print(f"Quantizing ONNX model to INT8 -> {int8_model_path} ...")
    quantize_dynamic(
        model_input=str(fp32_model_path),
        model_output=str(int8_model_path),
        weight_type=QuantType.QInt8,
    )

    fp32_mb = fp32_model_path.stat().st_size / (1024 * 1024)
    int8_mb = int8_model_path.stat().st_size / (1024 * 1024)
    shutil.rmtree(fp32_tmp)

    print(f"ONNX export complete: FP32={fp32_mb:.1f} MB -> INT8={int8_mb:.1f} MB")


def main():
    parser = argparse.ArgumentParser(description="Fine-tune DeBERTa-v3-xsmall for GeoGuard Tier 2")
    parser.add_argument("--model-name", type=str, default="microsoft/deberta-v3-xsmall")
    parser.add_argument("--data-dir", type=str, default="./data")
    parser.add_argument("--output-dir", type=str, default="./artifacts/tier2-spam-classifier")
    parser.add_argument("--epochs", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-5)
    parser.add_argument("--max-length", type=int, default=160)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--export-onnx", action="store_true")
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    out_dir = Path(args.output_dir)
    ckpt_dir = out_dir / "pytorch"
    ckpt_dir.mkdir(parents=True, exist_ok=True)

    train_ds = Dataset.from_list(load_jsonl(data_dir / "train.jsonl"))
    val_ds = Dataset.from_list(load_jsonl(data_dir / "val.jsonl"))
    test_ds = Dataset.from_list(load_jsonl(data_dir / "test.jsonl"))

    tokenizer = AutoTokenizer.from_pretrained(args.model_name)

    def tokenize(batch):
        return tokenizer(batch["text"], truncation=True, max_length=args.max_length)

    train_tok = train_ds.map(tokenize, batched=True, remove_columns=[c for c in train_ds.column_names if c not in ("label",)])
    val_tok = val_ds.map(tokenize, batched=True, remove_columns=[c for c in val_ds.column_names if c not in ("label",)])
    test_tok = test_ds.map(tokenize, batched=True, remove_columns=[c for c in test_ds.column_names if c not in ("label",)])

    model = AutoModelForSequenceClassification.from_pretrained(
        args.model_name,
        num_labels=3,
        id2label=ID2LABEL,
        label2id=LABEL2ID,
    )

    training_args = TrainingArguments(
        output_dir=str(out_dir / "runs"),
        eval_strategy="epoch",
        save_strategy="epoch",
        learning_rate=args.lr,
        per_device_train_batch_size=args.batch_size,
        per_device_eval_batch_size=args.batch_size * 2,
        num_train_epochs=args.epochs,
        weight_decay=0.01,
        warmup_ratio=0.1,
        load_best_model_at_end=True,
        metric_for_best_model="macro_f1",
        greater_is_better=True,
        fp16=torch.cuda.is_available(),
        logging_steps=50,
        save_total_limit=1,
        seed=args.seed,
        report_to="none",
    )

    trainer = SafetyWeightedTrainer(
        class_weights=[1.15, 1.0, 1.0],
        model=model,
        args=training_args,
        train_dataset=train_tok,
        eval_dataset=val_tok,
        processing_class=tokenizer,
        data_collator=DataCollatorWithPadding(tokenizer=tokenizer),
        compute_metrics=compute_metrics,
        callbacks=[EarlyStoppingCallback(early_stopping_patience=2)],
    )

    trainer.train()

    print("\nEvaluating best checkpoint on held-out test set ...")
    preds_out = trainer.predict(test_tok)
    y_true = preds_out.label_ids
    y_pred = np.argmax(preds_out.predictions, axis=-1)

    report_str = classification_report(
        y_true, y_pred, target_names=["genuine", "spam", "off_topic"], digits=4
    )
    cm = confusion_matrix(y_true, y_pred).tolist()
    print(report_str)
    print("Confusion Matrix (rows=true, cols=pred [genuine, spam, off_topic]):")
    print(cm)

    trainer.save_model(str(ckpt_dir))
    tokenizer.save_pretrained(str(ckpt_dir))

    metrics = {
        "model_name": args.model_name,
        "test_metrics": compute_metrics((preds_out.predictions, y_true)),
        "confusion_matrix": cm,
        "labels": ID2LABEL,
    }
    with (out_dir / "metrics.json").open("w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2)

    if args.export_onnx:
        export_quantized_onnx(ckpt_dir, out_dir / "onnx")


if __name__ == "__main__":
    main()
