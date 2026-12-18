"""Convert the MIT baseline weights to a real TensorFlow Lite model."""
import argparse
from pathlib import Path
from .model_builder import export_tflite, from_baseline


def main():
    parser=argparse.ArgumentParser(); parser.add_argument('--weights',default='public/models/asl-weights.json'); parser.add_argument('--output',default='public/models/asl-classifier.tflite'); parser.add_argument('--keras',default='python/models/asl-classifier.keras'); args=parser.parse_args()
    model=from_baseline(args.weights); Path(args.keras).parent.mkdir(parents=True,exist_ok=True); model.save(args.keras); export_tflite(model,args.output); print(args.output)


if __name__=='__main__': main()
