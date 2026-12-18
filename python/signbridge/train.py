"""Train on a user-provided CSV: 42 feature columns plus a label column (A-Z)."""
import argparse
import json
from pathlib import Path


def main():
    parser=argparse.ArgumentParser(); parser.add_argument('csv'); parser.add_argument('--label',default='label'); parser.add_argument('--epochs',type=int,default=40); parser.add_argument('--out',default='python/models'); args=parser.parse_args()
    import numpy as np
    import pandas as pd
    import tensorflow as tf
    from sklearn.model_selection import train_test_split
    from sklearn.metrics import classification_report
    from .model_builder import build_model, export_tflite
    frame=pd.read_csv(args.csv); labels=sorted(frame[args.label].astype(str).str.upper().unique()); expected=list('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    if not set(labels).issubset(expected): raise ValueError('Labels must be A-Z.')
    features=[column for column in frame.columns if column!=args.label]
    if len(features)!=42: raise ValueError('Expected 42 normalized landmark feature columns.')
    x=frame[features].to_numpy(dtype=np.float32); y=np.array([expected.index(value.upper()) for value in frame[args.label].astype(str)])
    x_train,x_test,y_train,y_test=train_test_split(x,y,test_size=.2,random_state=42,stratify=y)
    model=build_model(); model.compile(optimizer='adam',loss='sparse_categorical_crossentropy',metrics=['accuracy'])
    model.fit(x_train,y_train,validation_split=.15,epochs=args.epochs,batch_size=64,verbose=2)
    predictions=model.predict(x_test,verbose=0).argmax(axis=1); report=classification_report(y_test,predictions,output_dict=True,zero_division=0)
    out=Path(args.out); out.mkdir(parents=True,exist_ok=True); model.save(out/'asl-classifier.keras'); export_tflite(model,out/'asl-classifier.tflite'); (out/'training-report.json').write_text(json.dumps(report,indent=2)); print(json.dumps(report,indent=2))


if __name__=='__main__': main()
